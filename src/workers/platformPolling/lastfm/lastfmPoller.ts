import { redisCache } from "@/lib/redis";
import type { LastfmConnection } from "@/models/connectedPlatforms/types";
import { CURSOR_TTL } from "../processPlatformPolling";
import prisma from "@/utils/prisma.util";
import { saveListeningHistory } from "@/models/listeningHistory.model";
import type { lastfmPollerDeps, LastFmTrack } from "./types";
import { toLastfmTrack } from "./utils";
import { getUserRecentTracks } from "@/platforms/lastfm/getUserRecent";
import { enqueueDedupe } from "@/workers/dedupeAndEnrich/dedupe";
import { batchSaveTracks } from "./batchSaveTracks";
import { batchSaveArtists } from "./batchSaveArtists";

const defaultPollerDeps: lastfmPollerDeps = {
  cache: {
    set: redisCache.set.bind(redisCache),
    get: redisCache.get.bind(redisCache),
    del: redisCache.del.bind(redisCache),
  },
  getUserRecentTracks: getUserRecentTracks,
  saveListeningHistory: saveListeningHistory,
  transaction: (fn) => prisma.$transaction(fn) as any,
};

export const createLastfmPoller = (
  deps: lastfmPollerDeps = defaultPollerDeps,
) => {
  return async function lastfmPoller(connection: LastfmConnection) {
    const lockKey = `lastfm-poll-lock:${connection.userId}`;

    try {
      const cursorKey = `lastfm-cursor:${connection.userId}`;
      const cursor = await deps.cache.get(cursorKey);

      const data = await deps.getUserRecentTracks(
        connection.platformUsername,
        cursor ?? null,
      );

      const tracks = toLastfmTrack(data.recenttracks.track).filter(
        (t: LastFmTrack): t is LastFmTrack => t !== null,
      );

      console.error("tracks polled:", tracks.length);

      const uniqueTracks = [...new Map(tracks.map((t) => [t.url, t])).values()];
      console.error("unique tracks polled:", uniqueTracks.length);

      const artists = uniqueTracks.map((t) => [
        t.url,
        t.artistMbid,
        t.artistName,
      ]);
      const uniqueArtitsUrls = artists
        .map((a) => a[0]?.split("/_/")[0])
        .filter((url): url is string => !!url);

      const knownPlatformTracks = await prisma.platformTrack.findMany({
        where: {
          platformName: "lastfm",
          platformTrackId: { in: uniqueTracks.map((t) => t.url) },
        },
        select: {
          platformTrackId: true,
          trackId: true,
          track: { select: { durationMs: true, artists: true } },
        },
      });

      const knownPlatformArtists = await prisma.platformArtist.findMany({
        where: {
          platformName: "lastfm",
          platformArtistId: { in: uniqueArtitsUrls.flat() },
        },
        select: {
          platformArtistId: true,
          artistId: true,
          artist: true,
        },
      });

      // console.log("FROM THE DB", knownPlatformArtists);

      const knownUrlMap = new Map(
        knownPlatformTracks.map((t) => [
          t.platformTrackId, // urls
          {
            trackId: t.trackId,
            durationMs: t.track.durationMs,
            artists: t.track.artists,
          },
        ]),
      );

      const knownArtistUrlMap = new Map(
        knownPlatformArtists.map((a) => [
          a.platformArtistId,
          { artistId: a.artistId, artist: a.artist },
        ]),
      );

      const mbids = uniqueTracks
        .map((t) => t.trackMbid)
        .filter((m): m is string => !!m);

      const knownMbids = await prisma.trackIdentifier.findMany({
        where: {
          type: "MBID",
          value: { in: mbids },
        },
        select: {
          trackId: true,
          value: true,
        },
      });

      const knownMbidMap = new Map(knownMbids.map((m) => [m.value, m.trackId]));

      const knownArtistsMbids = await prisma.artistIdentifier.findMany({
        where: {
          type: "MBID",
          value: { in: uniqueArtitsUrls },
        },
        select: {
          artistId: true,
          value: true,
        },
      });

      const knownArtistMbidMap = new Map(
        knownArtistsMbids.map((m) => [m.value, m.artistId]),
      );

      const knownArtistMap = new Map(
        knownPlatformArtists.map((a) => [a.artist.name, a.artistId]),
      );

      const artistsToSave = await batchSaveArtists(
        artists,
        knownArtistUrlMap,
        knownArtistMbidMap,
        knownArtistMap,
        connection.userId,
      );

      await batchSaveTracks(
        tracks,
        knownUrlMap,
        knownMbidMap,
        artistsToSave,
        knownArtistMap,
        connection.userId,
      );

      await enqueueDedupe(connection.userId);

      const latestPlayedAt = tracks[0]?.playedAt;
      if (latestPlayedAt) {
        await deps.cache.set(
          cursorKey,
          latestPlayedAt + 1000,
          "EX",
          CURSOR_TTL,
        );
      }
    } finally {
      await deps.cache.del(lockKey).catch(console.error);
    }
  };
};

export const lastfmPoller = createLastfmPoller();
