import { fetchRecentTracks } from "@/platforms/spotify/utils";
import { redisCache } from "@/lib/redis";
import prisma from "@/utils/prisma.util";
import { enqueueDedupe } from "@/workers/dedupeAndEnrich/dedupe";
import type { SpotifyConnection } from "@/models/connectedPlatforms/types";
import { batchSaveSpotifyArtists } from "./batchSaveArtists";
import { batchSaveSpotifyTracks } from "./batchSaveTracks";

export type SpotifyPollerDeps = {
  fetchRecentTracks: typeof fetchRecentTracks;
  cache: {
    set: typeof redisCache.set;
    get: typeof redisCache.get;
    del: typeof redisCache.del;
  };
  findKnownPlatformTracks: typeof prisma.platformTrack.findMany;
  findKnownPlatformArtists: typeof prisma.platformArtist.findMany;
  findKnownTrackISRCs: typeof prisma.trackIdentifier.findMany;
  saveArtists: typeof batchSaveSpotifyArtists;
  saveTracks: typeof batchSaveSpotifyTracks;
  enqueueDedupe: typeof enqueueDedupe;
};

const defaultPollerDeps: SpotifyPollerDeps = {
  fetchRecentTracks,
  cache: {
    set: redisCache.set.bind(redisCache),
    get: redisCache.get.bind(redisCache),
    del: redisCache.del.bind(redisCache),
  },
  findKnownPlatformTracks: prisma.platformTrack.findMany.bind(
    prisma.platformTrack,
  ),
  findKnownPlatformArtists: prisma.platformArtist.findMany.bind(
    prisma.platformArtist,
  ),
  findKnownTrackISRCs: prisma.trackIdentifier.findMany.bind(
    prisma.trackIdentifier,
  ),
  saveArtists: batchSaveSpotifyArtists,
  saveTracks: batchSaveSpotifyTracks,
  enqueueDedupe,
};

export const createSpotifyPoller = (
  deps: SpotifyPollerDeps = defaultPollerDeps,
) =>
  async function spotifyPoller(connection: SpotifyConnection) {
    const cursorKey = `spotify-cursor:${connection.userId}`;
    const cursor = await deps.cache.get(cursorKey);

    const tracks = await deps.fetchRecentTracks(
      connection,
      cursor ?? undefined,
    );

    if (tracks.length === 0) {
      console.log(`No new tracks for ${connection.userId}`);
      return;
    }

    const uniqueTracks = [
      ...new Map(
        tracks.map((track) => [track.platformTrackId, track]),
      ).values(),
    ];

    const uniqueArtists = [
      ...new Map(
        uniqueTracks
          .flatMap((track) => track.artists)
          .map((artist) => [artist.platformId, artist]),
      ).values(),
    ];

    const uniqueArtistPlatformIds = uniqueArtists.map(
      (artist) => artist.platformId,
    );

    const knownPlatformTracks = await deps.findKnownPlatformTracks({
      where: {
        platformTrackId: {
          in: uniqueTracks.map((track) => track.platformTrackId),
        },
        platformName: "spotify",
      },
      select: {
        id: true,
        trackId: true,
        platformTrackId: true,
      },
    });

    const knownPlatformArtists = await deps.findKnownPlatformArtists({
      where: {
        platformArtistId: { in: uniqueArtistPlatformIds },
        platformName: "spotify",
      },
      select: {
        id: true,
        artistId: true,
        platformArtistId: true,
      },
    });

    const isrcs = [
      ...new Set(
        uniqueTracks
          .map((track) => track.isrc)
          .filter((isrc): isrc is string => Boolean(isrc)),
      ),
    ];

    const knownTrackISRCs = isrcs.length
      ? await deps.findKnownTrackISRCs({
          where: {
            type: "ISRC",
            value: { in: isrcs },
          },
          select: {
            trackId: true,
            value: true,
          },
        })
      : [];

    const artistsSaved = await deps.saveArtists(
      uniqueArtists,
      knownPlatformArtists,
    );

    await deps.saveTracks(
      tracks,
      knownPlatformTracks,
      knownTrackISRCs,
      artistsSaved,
      connection.userId,
    );

    await deps.enqueueDedupe(connection.userId);

    const latestTrack = tracks.reduce((latest, current) =>
      current.playedAt.getTime() > latest.playedAt.getTime() ? current : latest,
    );

    const nextCursorMs =
      latestTrack.playedAt.getTime() + latestTrack.durationMs;

    await deps.cache.set(cursorKey, String(nextCursorMs));
  };

export const spotifyPoller = createSpotifyPoller();
