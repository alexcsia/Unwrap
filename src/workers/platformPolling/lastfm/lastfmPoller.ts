import { redisCache } from "@/lib/redis";
import type { LastfmConnection } from "@/models/connectedPlatforms/types";
import { CURSOR_TTL } from "../constants";
import prisma from "@/utils/prisma.util";
import type { LastFmTrack } from "./types";
import { toLastfmTrack } from "./utils";
import { getUserRecentTracks } from "@/platforms/lastfm/getUserRecent";
import { enqueueDedupe } from "@/workers/dedupeAndEnrich/dedupe";
import { batchSaveTracks } from "./batchSaveTracks";
import { batchSaveArtists } from "./batchSaveArtists";

export type LastfmPollerDeps = {
  cache: {
    set: typeof redisCache.set;
    get: typeof redisCache.get;
    del: typeof redisCache.del;
  };
  getUserRecentTracks: typeof getUserRecentTracks;
  toLastfmTrack: typeof toLastfmTrack;
  findKnownPlatformTracks: typeof prisma.platformTrack.findMany;
  findKnownPlatformArtists: typeof prisma.platformArtist.findMany;
  findKnownTrackMbids: typeof prisma.trackIdentifier.findMany;
  findKnownArtistMbids: typeof prisma.artistIdentifier.findMany;
  batchSaveArtists: typeof batchSaveArtists;
  batchSaveTracks: typeof batchSaveTracks;
  enqueueDedupe: typeof enqueueDedupe;
};

const defaultPollerDeps: LastfmPollerDeps = {
  cache: {
    set: redisCache.set.bind(redisCache),
    get: redisCache.get.bind(redisCache),
    del: redisCache.del.bind(redisCache),
  },
  getUserRecentTracks,
  toLastfmTrack,
  findKnownPlatformTracks: prisma.platformTrack.findMany.bind(
    prisma.platformTrack,
  ),
  findKnownPlatformArtists: prisma.platformArtist.findMany.bind(
    prisma.platformArtist,
  ),
  findKnownTrackMbids: prisma.trackIdentifier.findMany.bind(
    prisma.trackIdentifier,
  ),
  findKnownArtistMbids: prisma.artistIdentifier.findMany.bind(
    prisma.artistIdentifier,
  ),
  batchSaveArtists,
  batchSaveTracks,
  enqueueDedupe,
};

export const createLastfmPoller = (
  deps: LastfmPollerDeps = defaultPollerDeps,
) => {
  return async function lastfmPoller(connection: LastfmConnection) {
    const cursorKey = `lastfm-cursor:${connection.userId}`;

    const cursor = await deps.cache.get(cursorKey);

    const data = await deps.getUserRecentTracks(
      connection.platformUsername,
      cursor ?? null,
    );

    const tracks = deps
      .toLastfmTrack(data.recenttracks.track)
      .filter((track): track is LastFmTrack => track !== null);

    const uniqueTracks = [
      ...new Map(tracks.map((track) => [track.url, track])).values(),
    ];

    const artists = uniqueTracks.map((track) => [
      track.url,
      track.artistMbid,
      track.artistName,
    ]);

    const uniqueArtistUrls = [
      ...new Set(
        artists
          .map((artist) => artist[0]?.split("/_/")[0])
          .filter((url): url is string => Boolean(url)),
      ),
    ];

    const knownPlatformTracks = await deps.findKnownPlatformTracks({
      where: {
        platformName: "lastfm",
        platformTrackId: {
          in: uniqueTracks.map((track) => track.url),
        },
      },
      select: {
        platformTrackId: true,
        trackId: true,
        track: {
          select: {
            durationMs: true,
            artists: true,
          },
        },
      },
    });

    const knownPlatformArtists = await deps.findKnownPlatformArtists({
      where: {
        platformName: "lastfm",
        platformArtistId: {
          in: uniqueArtistUrls,
        },
      },
      select: {
        platformArtistId: true,
        artistId: true,
        artist: true,
      },
    });

    const knownUrlMap = new Map(
      knownPlatformTracks.map((track) => [
        track.platformTrackId,
        {
          trackId: track.trackId,
          durationMs: track.track.durationMs,
          artists: track.track.artists,
        },
      ]),
    );

    const knownArtistUrlMap = new Map(
      knownPlatformArtists.map((artist) => [
        artist.platformArtistId,
        {
          artistId: artist.artistId,
          artist: artist.artist,
        },
      ]),
    );

    const mbids = [
      ...new Set(
        uniqueTracks
          .map((track) => track.trackMbid)
          .filter((mbid): mbid is string => Boolean(mbid)),
      ),
    ];

    const knownMbids = mbids.length
      ? await deps.findKnownTrackMbids({
          where: {
            type: "MBID",
            value: { in: mbids },
          },
          select: {
            trackId: true,
            value: true,
          },
        })
      : [];

    const knownMbidMap = new Map(
      knownMbids.map((mbid) => [mbid.value, mbid.trackId]),
    );

    const knownArtistsMbids = uniqueArtistUrls.length
      ? await deps.findKnownArtistMbids({
          where: {
            type: "MBID",
            value: { in: uniqueArtistUrls },
          },
          select: {
            artistId: true,
            value: true,
          },
        })
      : [];

    const knownArtistMbidMap = new Map(
      knownArtistsMbids.map((mbid) => [mbid.value, mbid.artistId]),
    );

    const knownArtistMap = new Map(
      knownPlatformArtists.map((artist) => [
        artist.artist.name,
        artist.artistId,
      ]),
    );

    const artistsToSave = await deps.batchSaveArtists(
      artists,
      knownArtistUrlMap,
      knownArtistMbidMap,
      knownArtistMap,
      connection.userId,
    );

    await deps.batchSaveTracks(
      tracks,
      knownUrlMap,
      knownMbidMap,
      artistsToSave,
      knownArtistMap,
      connection.userId,
    );

    await deps.enqueueDedupe(connection.userId);

    const latestPlayedAt = tracks[0]?.playedAt;

    if (latestPlayedAt) {
      await deps.cache.set(cursorKey, latestPlayedAt + 1000, "EX", CURSOR_TTL);
    }
  };
};

export const lastfmPoller = createLastfmPoller();
