import prisma from "@/utils/prisma.util";
import * as trackModel from "@/models/track/track.model";
import * as artistModel from "@/models/artist/artist.model";
import * as listeningHistoryModel from "@/models/listeningHistory.model";
import * as spotifyUtils from "@/platforms/spotify/utils";
import { redisCache } from "@/lib/redis";
import type {
  SpotifyArtistDTO,
  SpotifyListeningHistoryDTO,
  SpotifyTrackDTO,
} from "@/platforms/spotify/types";
import type { UploadData, UploadArtist, IngestBatchJobData } from "../types";
import { CACHE_TTL_SEC } from "../shared/rateLimit";
import { Prisma } from "@prisma/client";

export const toSpotifyDTOs = (
  entry: UploadData,
  resolvedArtists: UploadArtist[],
): {
  track: SpotifyTrackDTO;
  listeningHistory: SpotifyListeningHistoryDTO;
  artists: SpotifyArtistDTO[];
} => {
  const track: SpotifyTrackDTO = {
    platformTrackId: entry.platformTrackId,
    trackName: entry.trackName,
    albumName: entry.albumName,
    durationMs: entry.durationMs,
    metadata: entry.metadata,
    isrc: entry.isrc,
  };

  const listeningHistory: SpotifyListeningHistoryDTO = {
    playedAt: entry.playedAt,
    platformName: entry.platformName,
    source: entry.source,
    uploadedAt: entry.uploadedAt,
  };

  const artists: SpotifyArtistDTO[] = resolvedArtists.map((a) => ({
    name: a.name,
    genres: [],
    imageUrl: undefined,
    platformId: a.platformId,
  }));

  return { track, listeningHistory, artists };
};

export function toUploadData(
  userId: string,
  rawEntry: IngestBatchJobData["entries"][number],
): UploadData {
  return {
    userId,
    platformTrackId: rawEntry.spotify_track_uri.replace(/^spotify:track:/, ""),
    platformName: "spotify",

    trackName: rawEntry.master_metadata_track_name,
    albumName: rawEntry.master_metadata_album_album_name,
    durationMs: rawEntry.ms_played,
    source: "upload",
    isrc: rawEntry.isrc || undefined,
    metadata: rawEntry.metadata ?? {},
    playedAt: new Date(rawEntry.ts),
    uploadedAt: rawEntry.uploadedAt
      ? new Date(rawEntry.uploadedAt)
      : new Date(),
    artists: [
      {
        name: rawEntry.master_metadata_album_artist_name,
        platformId: `pending:${rawEntry.master_metadata_album_artist_name}`,
      },
    ],
  };
}
export type SaveHistoryRepo = {
  findOrCreateTrack: typeof trackModel.findOrCreateTrack;
  findOrCreateArtist: typeof artistModel.findOrCreateArtist;
  connectArtistsAndTrack: typeof trackModel.connectArtistsAndTrack;
  saveListeningHistory: typeof listeningHistoryModel.saveListeningHistory;

  transaction: <T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ) => Promise<T>;
};

const defaultSaveHistoryRepo: SaveHistoryRepo = {
  findOrCreateTrack: trackModel.findOrCreateTrack,
  findOrCreateArtist: artistModel.findOrCreateArtist,
  connectArtistsAndTrack: trackModel.connectArtistsAndTrack,
  saveListeningHistory: listeningHistoryModel.saveListeningHistory,
  transaction: (callback) =>
    prisma.$transaction(async (tx) => callback(tx), {
      maxWait: 10_000,
      timeout: 30_000,
    }),
};
export const createSaveHistoryRecords =
  (repo: SaveHistoryRepo = defaultSaveHistoryRepo) =>
  async (
    track: SpotifyTrackDTO,
    artists: SpotifyArtistDTO[],
    listeningHistory: SpotifyListeningHistoryDTO,
    entry: UploadData,
    userId: string,
  ) => {
    const saveInTransaction = async (tx: Prisma.TransactionClient) => {
      const savedTrack = await repo.findOrCreateTrack(
        track,
        entry.platformName,
        tx,
      );

      const savedArtists = await repo.findOrCreateArtist(
        artists,
        entry.platformName,
        tx,
      );

      await repo.connectArtistsAndTrack(savedTrack, savedArtists, tx);

      await repo.saveListeningHistory(
        listeningHistory,
        savedTrack.id,
        userId,
        tx,
      );

      return savedTrack;
    };

    try {
      return await repo.transaction(saveInTransaction);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        console.warn(
          "[History] Unique constraint conflict. Retrying in a new transaction.",
          error.meta?.target,
        );

        return repo.transaction(saveInTransaction);
      }

      throw error;
    }
  };

export const saveHistoryRecords = createSaveHistoryRecords();

export interface SpotifyArtistsDeps {
  getSpotifyArtistIds: (trackIds: string[]) => Promise<
    {
      trackId: string;
      artists: {
        platformId: string;
        name: string;
      }[];
      isrc: string | null;
    }[]
  >;

  cache: {
    get: (key: string) => Promise<string | null>;
    expire: (key: string, seconds: number) => Promise<unknown>;
    set: (
      key: string,
      value: string,
      mode: "EX",
      seconds: number,
    ) => Promise<unknown>;
  };

  cacheTtlSec: number;
}

const defaultSpotifyArtistsDeps: SpotifyArtistsDeps = {
  getSpotifyArtistIds: spotifyUtils.getSpotifyArtistIds,
  cache: redisCache,
  cacheTtlSec: CACHE_TTL_SEC,
};
export const createFetchAndCacheSpotifyArtists =
  (deps: SpotifyArtistsDeps = defaultSpotifyArtistsDeps) =>
  async (
    entries: UploadData[],
  ): Promise<
    Map<
      string,
      {
        artists: UploadArtist[];
        isrc: string | null;
      }
    >
  > => {
    const uniqueEntries = [
      ...new Map(
        entries.map((entry) => [entry.platformTrackId, entry]),
      ).values(),
    ];

    const result = new Map<
      string,
      {
        artists: UploadArtist[];
        isrc: string | null;
      }
    >();

    const metadataToFetch: UploadData[] = [];

    for (const entry of uniqueEntries) {
      const cacheKey = `spotify:track:${entry.platformTrackId}:artists`;
      const cached = await deps.cache.get(cacheKey);

      if (cached) {
        await deps.cache.expire(cacheKey, deps.cacheTtlSec);

        const metadata = JSON.parse(cached);

        result.set(entry.platformTrackId, {
          artists: Array.isArray(metadata)
            ? metadata
            : (metadata.artists ?? []),
          isrc: Array.isArray(metadata) ? null : (metadata.isrc ?? null),
        });
      } else {
        metadataToFetch.push(entry);
      }
    }

    if (metadataToFetch.length === 0) return result;

    const trackIdEntries = metadataToFetch
      .map((entry) => ({
        entry,
        trackId: entry.platformTrackId.includes(":")
          ? entry.platformTrackId.split(":")[2]
          : entry.platformTrackId,
      }))
      .filter(
        (item): item is { entry: UploadData; trackId: string } =>
          typeof item.trackId === "string" && item.trackId.length > 0,
      );

    const trackIds = trackIdEntries.map((item) => item.trackId);

    for (let i = 0; i < trackIds.length; i += 50) {
      const batch = trackIds.slice(i, i + 50);
      const metadata = await deps.getSpotifyArtistIds(batch);

      const metadataByTrackId = new Map(
        metadata.map((item) => [item.trackId, item]),
      );

      for (const item of trackIdEntries.slice(i, i + 50)) {
        const trackMetadata = metadataByTrackId.get(item.trackId);

        if (!trackMetadata) continue;

        const cacheKey = `spotify:track:${item.entry.platformTrackId}:artists`;

        const resolved = {
          artists: trackMetadata.artists,
          isrc: trackMetadata.isrc,
        };

        await deps.cache.set(
          cacheKey,
          JSON.stringify(resolved),
          "EX",
          deps.cacheTtlSec,
        );

        result.set(item.entry.platformTrackId, resolved);
      }
    }

    return result;
  };

export const fetchAndCacheSpotifyArtists = createFetchAndCacheSpotifyArtists();
