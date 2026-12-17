import type { SpotifyConnection } from "@/models/connectedPlatforms/types";
import { ApiError } from "@/errors/ApiError";
import { recentTracksInput } from "./validators";
import { refreshAccessToken as realRefresh } from "@/platforms/spotify/auth";
import { SpotifyApi } from "@spotify/web-api-ts-sdk";
import z from "zod";
import { redisCache } from "@/lib/redis";
import {
  spotifyFetch,
  type SpotifyRateGate,
} from "@/workers/shared/spotifyFetch";
import { spotifyGate } from "@/lib/rateGate";

type RecentTracksInput = z.infer<typeof recentTracksInput>;

export type SpotifyHistoryItem = {
  platformTrackId: string;
  trackName: string;
  albumName: string;
  durationMs: number;
  playedAt: Date;
  platformName: string;
  source: string;
  uploadedAt: Date;
  metadata: unknown;
  isrc?: string;
  artists: { name: string; platformId: string }[];
};
export type SpotifyUtilsDeps = {
  createClient: (user: SpotifyConnection) => {
    player: {
      getRecentlyPlayedTracks: (limit: number, opts?: any) => Promise<any>;
    };
  };
  refreshAccessToken: (user: SpotifyConnection) => Promise<string>;
  fetch: typeof fetch;
  cache: {
    get: (key: string) => Promise<string | null>;
    set: (
      key: string,
      value: string,
      mode: "EX",
      seconds: number,
    ) => Promise<unknown>;
  };
  rateGate: SpotifyRateGate;
};

const defaultDeps: SpotifyUtilsDeps = {
  createClient: (user) =>
    SpotifyApi.withAccessToken(process.env.SPOTIFY_CLIENT_ID!, {
      access_token: user.accessToken,
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: user.refreshToken,
    }) as any,
  refreshAccessToken: realRefresh,
  fetch: fetch.bind(globalThis),
  cache: redisCache,
  rateGate: spotifyGate,
};

export const createSpotifyUtils = (deps: SpotifyUtilsDeps = defaultDeps) => {
  const fetchRecentTracks = async (
    user: SpotifyConnection,
    cursor?: string,
    retried = false,
  ): Promise<RecentTracksInput[]> => {
    const params = new URLSearchParams({ limit: "50" });
    if (cursor) params.set("after", String(Number(cursor)));

    const response = await spotifyFetch(
      deps.fetch,
      `https://api.spotify.com/v1/me/player/recently-played?${params}`,
      { headers: { Authorization: `Bearer ${user.accessToken}` } },
      deps.rateGate,
    );

    if (response.status === 401 && !retried) {
      const newAccessToken = await deps.refreshAccessToken(user);

      return fetchRecentTracks(
        { ...user, accessToken: newAccessToken },
        cursor,
        true,
      );
    }

    if (!response.ok) {
      throw new ApiError(
        502,
        "SPOTIFY_API_ERROR",
        `Failed to fetch Spotify listening history: ${response.status}`,
      );
    }

    const recentTracks = await response.json();

    return recentTracks.items.map((item: any) => ({
      userId: user.userId,
      platformTrackId: item.track.id,
      platformName: "spotify",
      playedAt: new Date(
        new Date(item.played_at).getTime() - item.track.duration_ms,
      ),
      trackName: item.track.name,
      albumName: item.track.album.name,
      durationMs: item.track.duration_ms,
      source: "get_recently_played",
      metadata: null,
      isrc: item.track.external_ids?.isrc,
      uploadedAt: new Date(),
      artists: item.track.artists.map((artist: any) => ({
        platformId: artist.id,
        name: artist.name,
      })),
    }));
  };

  const SPOTIFY_TOKEN_CACHE_KEY = "spotify:client-token";
  let tokenRequest: Promise<string> | null = null;

  const getClientToken = async (forceRefresh = false): Promise<string> => {
    if (!forceRefresh) {
      const cached = await deps.cache.get(SPOTIFY_TOKEN_CACHE_KEY);
      if (cached) return cached;
    }

    tokenRequest ??= (async () => {
      const clientId = process.env.SPOTIFY_CLIENT_ID;
      const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;

      if (!clientId || !clientSecret) {
        throw new ApiError(
          500,
          "DEFAULT",
          "Missing Spotify client credentials",
        );
      }

      const res = await spotifyFetch(
        deps.fetch,
        "https://accounts.spotify.com/api/token",
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(
              `${clientId}:${clientSecret}`,
            ).toString("base64")}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: "grant_type=client_credentials",
        },
        deps.rateGate,
      );

      if (!res.ok) {
        throw new ApiError(
          502,
          "SPOTIFY_API_ERROR",
          `Spotify token request failed: ${res.status}`,
        );
      }

      const body = await res.json();

      if (!body?.access_token) {
        throw new ApiError(
          502,
          "SPOTIFY_API_ERROR",
          "Spotify returned no token",
        );
      }

      const ttl = Math.max(60, Number(body.expires_in ?? 3600) - 60);

      await deps.cache.set(
        SPOTIFY_TOKEN_CACHE_KEY,
        body.access_token,
        "EX",
        ttl,
      );

      return body.access_token as string;
    })().finally(() => {
      tokenRequest = null;
    });

    return tokenRequest;
  };

  const getSpotifyArtistIds = async (
    trackIds: string[],
  ): Promise<
    {
      trackId: string;
      artists: { platformId: string; name: string }[];
      isrc: string | null;
    }[]
  > => {
    const uniqueTrackIds = [...new Set(trackIds)].filter(Boolean);

    if (uniqueTrackIds.length === 0) return [];

    const results: {
      trackId: string;
      artists: { platformId: string; name: string }[];
      isrc: string | null;
    }[] = [];

    for (let i = 0; i < uniqueTrackIds.length; i += 50) {
      const batch = uniqueTrackIds.slice(i, i + 50);

      let token = await getClientToken();

      let response = await spotifyFetch(
        deps.fetch,
        `https://api.spotify.com/v1/tracks?ids=${batch.join(",")}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
        deps.rateGate,
      );

      if (response.status === 401) {
        token = await getClientToken(true);

        response = await spotifyFetch(
          deps.fetch,
          `https://api.spotify.com/v1/tracks?ids=${batch.join(",")}`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
          deps.rateGate,
        );
      }

      if (!response.ok) {
        const text = await response.text();

        throw new ApiError(
          502,
          "SPOTIFY_API_ERROR",
          `Spotify API failed: ${text}`,
        );
      }

      const body = await response.json();

      for (const track of body?.tracks ?? []) {
        if (!track) continue;

        results.push({
          trackId: track.id,
          artists: (track.artists ?? []).map((artist: any) => ({
            platformId: artist.id,
            name: artist.name,
          })),
          isrc: track.external_ids?.isrc ?? null,
        });
      }
    }

    return results;
  };

  return { fetchRecentTracks, getSpotifyArtistIds };
};
export const { fetchRecentTracks, getSpotifyArtistIds } = createSpotifyUtils();
