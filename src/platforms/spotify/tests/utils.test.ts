import { describe, test, expect, beforeEach, mock } from "bun:test";
import { SpotifyRateLimitError } from "@/errors/spotifyRateLimitError";
import type { SpotifyConnection } from "@/models/connectedPlatforms/types";
import { createSpotifyUtils } from "../utils";

const refreshAccessToken = mock();
const fetchMock = mock();
const createClientMock = mock();

const cacheMock = {
  get: mock(),
  set: mock(),
};
const rateGateMock = {
  blockedFor: mock(),
  block: mock(),
};

const { fetchRecentTracks, getSpotifyArtistIds } = createSpotifyUtils({
  refreshAccessToken: refreshAccessToken as any,
  fetch: fetchMock as any,
  createClient: createClientMock as any,
  cache: cacheMock as any,
  rateGate: rateGateMock,
});
const user: SpotifyConnection = {
  userId: "user-123",
  accessToken: "access-token",
  refreshToken: "refresh-token",
  platformName: "spotify",
  platformUserId: "spotify-user-123",
  expiresAt: new Date(Date.now() + 3600 * 1000),
} as any;

const mockSpotifyTrack = {
  id: "sp-track-1",
  name: "Superstitious",
  album: { name: "Talking Book" },
  duration_ms: 245000,
  external_ids: { isrc: "USMO17200123" },
  artists: [{ id: "sp-artist-1", name: "Stevie Wonder" }],
};

const mockRecentlyPlayedResponse = {
  items: [
    {
      track: mockSpotifyTrack,
      played_at: "2024-06-01T12:00:00Z",
    },
  ],
  cursors: {
    after: "1717243200000",
    before: "1717243200000",
  },
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const errorResponse = (status: number, headers: Record<string, string> = {}) =>
  new Response("", { status, headers });

const mockTrackMetadata = () => ({
  id: "sp-track-1",
  name: "Test Track",
  artists: [
    {
      id: "artist-1",
      name: "Test Artist",
    },
  ],
  external_ids: {
    isrc: "USRC12345678",
  },
});

beforeEach(() => {
  fetchMock.mockReset();
  refreshAccessToken.mockReset();
  createClientMock.mockReset();

  cacheMock.get.mockReset();
  cacheMock.set.mockReset();

  refreshAccessToken.mockResolvedValue("new-access-token");
  rateGateMock.blockedFor.mockReset();
  rateGateMock.block.mockReset();

  rateGateMock.blockedFor.mockResolvedValue(0);
  rateGateMock.block.mockResolvedValue(undefined);
  cacheMock.get.mockResolvedValue("client-token");
  cacheMock.set.mockResolvedValue("OK");
});

describe("fetchRecentTracks", () => {
  test("returns mapped tracks from Spotify response", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(mockRecentlyPlayedResponse));

    const result = await fetchRecentTracks(user);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      userId: "user-123",
      platformTrackId: "sp-track-1",
      platformName: "spotify",
      trackName: "Superstitious",
      albumName: "Talking Book",
      durationMs: 245000,
      isrc: "USMO17200123",
      source: "get_recently_played",
    });
  });

  test("maps artists correctly", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(mockRecentlyPlayedResponse));

    const result = await fetchRecentTracks(user);

    expect(result[0]!.artists).toEqual([
      {
        platformId: "sp-artist-1",
        name: "Stevie Wonder",
      },
    ]);
  });

  test("calculates playedAt by subtracting track duration from played_at", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(mockRecentlyPlayedResponse));

    const result = await fetchRecentTracks(user);

    expect(result[0]!.playedAt).toBeInstanceOf(Date);
    expect(result[0]!.playedAt.getTime()).toBe(
      new Date("2024-06-01T12:00:00Z").getTime() - 245000,
    );
  });

  test("returns empty array when Spotify returns no tracks", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));

    const result = await fetchRecentTracks(user);

    expect(result).toHaveLength(0);
  });

  test("passes cursor to Spotify API when provided", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));

    await fetchRecentTracks(user, "1717243200000");

    const requestedUrl = new URL(fetchMock.mock.calls[0]![0] as string);

    expect(requestedUrl.searchParams.get("limit")).toBe("50");
    expect(requestedUrl.searchParams.get("after")).toBe("1717243200000");
  });

  test("omits after parameter when no cursor is provided", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));

    await fetchRecentTracks(user);

    const requestedUrl = new URL(fetchMock.mock.calls[0]![0] as string);

    expect(requestedUrl.searchParams.get("limit")).toBe("50");
    expect(requestedUrl.searchParams.has("after")).toBe(false);
  });

  test("sends the user's access token", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));

    await fetchRecentTracks(user);

    const init = fetchMock.mock.calls[0]![1] as RequestInit;

    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer access-token",
    );
  });

  test("refreshes token and retries on 401", async () => {
    fetchMock
      .mockResolvedValueOnce(errorResponse(401))
      .mockResolvedValueOnce(jsonResponse(mockRecentlyPlayedResponse));

    refreshAccessToken.mockResolvedValue("new-access-token");

    const result = await fetchRecentTracks(user);

    expect(refreshAccessToken).toHaveBeenCalledWith(user);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(1);

    const retryInit = fetchMock.mock.calls[1]![1] as RequestInit;

    expect(new Headers(retryInit.headers).get("Authorization")).toBe(
      "Bearer new-access-token",
    );
  });

  test("does not refresh more than once", async () => {
    fetchMock
      .mockResolvedValueOnce(errorResponse(401))
      .mockResolvedValueOnce(errorResponse(401));

    await expect(fetchRecentTracks(user)).rejects.toMatchObject({
      statusCode: 502,
      code: "SPOTIFY_API_ERROR",
    });

    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("throws a 502 for other Spotify API failures", async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(500));

    await expect(fetchRecentTracks(user)).rejects.toMatchObject({
      statusCode: 502,
      code: "SPOTIFY_API_ERROR",
    });
  });

  test("propagates SpotifyRateLimitError", async () => {
    fetchMock.mockRejectedValueOnce(new SpotifyRateLimitError("30"));

    await expect(fetchRecentTracks(user)).rejects.toBeInstanceOf(
      SpotifyRateLimitError,
    );
  });
});

describe("getSpotifyArtistIds", () => {
  test("returns empty array for an empty list", async () => {
    const result = await getSpotifyArtistIds([]);

    expect(result).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("returns mapped track metadata and artists", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        tracks: [mockTrackMetadata()],
      }),
    );

    const result = await getSpotifyArtistIds(["sp-track-1"]);

    expect(result).toEqual([
      {
        trackId: "sp-track-1",
        artists: [
          {
            platformId: "artist-1",
            name: "Test Artist",
          },
        ],
        isrc: "USRC12345678",
      },
    ]);
  });

  test("uses the batch tracks endpoint", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ tracks: [] }));

    await getSpotifyArtistIds(["track-1", "track-2"]);

    const url = fetchMock.mock.calls[0]![0] as string;

    expect(url).toBe("https://api.spotify.com/v1/tracks?ids=track-1,track-2");
  });

  test("deduplicates track IDs", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ tracks: [] }));

    await getSpotifyArtistIds(["track-1", "track-1", "track-2"]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://api.spotify.com/v1/tracks?ids=track-1,track-2",
    );
  });

  test("splits requests into batches of at most 50 tracks", async () => {
    const trackIds = Array.from({ length: 51 }, (_, i) => `track-${i}`);

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ tracks: [] }))
      .mockResolvedValueOnce(jsonResponse({ tracks: [] }));

    await getSpotifyArtistIds(trackIds);

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstUrl = fetchMock.mock.calls[0]![0] as string;
    const secondUrl = fetchMock.mock.calls[1]![0] as string;

    expect(new URL(firstUrl).searchParams.get("ids")!.split(",")).toHaveLength(
      50,
    );

    expect(new URL(secondUrl).searchParams.get("ids")!.split(",")).toHaveLength(
      1,
    );
  });

  test("refreshes client token and retries on 401", async () => {
    const originalClientId = process.env.SPOTIFY_CLIENT_ID;
    const originalClientSecret = process.env.SPOTIFY_CLIENT_SECRET;

    process.env.SPOTIFY_CLIENT_ID = "test-client-id";
    process.env.SPOTIFY_CLIENT_SECRET = "test-client-secret";

    try {
      cacheMock.get.mockResolvedValueOnce("expired-token");

      fetchMock
        .mockResolvedValueOnce(errorResponse(401))
        .mockResolvedValueOnce(
          jsonResponse({
            access_token: "new-client-token",
            expires_in: 3600,
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            tracks: [mockTrackMetadata()],
          }),
        );

      const result = await getSpotifyArtistIds(["sp-track-1"]);

      expect(result).toEqual([
        {
          trackId: "sp-track-1",
          artists: [
            {
              platformId: "artist-1",
              name: "Test Artist",
            },
          ],
          isrc: "USRC12345678",
        },
      ]);

      expect(fetchMock).toHaveBeenCalledTimes(3);

      expect(cacheMock.set).toHaveBeenCalledWith(
        "spotify:client-token",
        "new-client-token",
        "EX",
        3540,
      );
    } finally {
      if (originalClientId === undefined) {
        delete process.env.SPOTIFY_CLIENT_ID;
      } else {
        process.env.SPOTIFY_CLIENT_ID = originalClientId;
      }

      if (originalClientSecret === undefined) {
        delete process.env.SPOTIFY_CLIENT_SECRET;
      } else {
        process.env.SPOTIFY_CLIENT_SECRET = originalClientSecret;
      }
    }
  });

  test("filters null tracks returned by Spotify", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        tracks: [null, mockTrackMetadata()],
      }),
    );

    const result = await getSpotifyArtistIds(["sp-track-1", "sp-track-2"]);

    expect(result).toHaveLength(1);
    expect(result[0]!.trackId).toBe("sp-track-1");
  });

  test("throws a 502 on other API failures", async () => {
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));

    await expect(getSpotifyArtistIds(["sp-track-1"])).rejects.toMatchObject({
      statusCode: 502,
      code: "SPOTIFY_API_ERROR",
    });
  });

  test("propagates SpotifyRateLimitError", async () => {
    fetchMock.mockRejectedValueOnce(new SpotifyRateLimitError("12"));

    await expect(getSpotifyArtistIds(["sp-track-1"])).rejects.toBeInstanceOf(
      SpotifyRateLimitError,
    );
  });
});
