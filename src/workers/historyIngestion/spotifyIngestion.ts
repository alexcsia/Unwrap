import workerUtils from "../shared";
import { redisCache } from "@/lib/redis";
import * as ingestionHelpers from "./helpers";
import type { UploadArtist, UploadData } from "../types";
import type { IngestionResult } from "./types";

export async function spotifyIngestion(
  userId: string,
  entries: UploadData[],
): Promise<IngestionResult> {
  const resolvedEntries = await Promise.all(
    entries.map(async (entry) => {
      const isPending = entry.artists.some((a: UploadArtist) =>
        a.platformId.startsWith("pending:"),
      );

      if (!isPending) return entry;

      const cacheKey = `spotify:track:${entry.platformTrackId}:artists`;
      const cached = await redisCache.get(cacheKey);

      if (!cached) {
        console.warn(
          `[Spotify] Metadata missing for track: ${entry.platformTrackId}`,
        );
        return entry;
      }

      await redisCache.expire(cacheKey, workerUtils.rateLimits.CACHE_TTL_SEC);

      const metadata = JSON.parse(cached);

      if (Array.isArray(metadata)) {
        entry.artists = metadata;
      } else {
        entry.artists = metadata.artists ?? entry.artists;
        entry.isrc = metadata.isrc ?? null;
      }

      return entry;
    }),
  );

  const DB_CONCURRENCY = 5;

  for (let i = 0; i < resolvedEntries.length; i += DB_CONCURRENCY) {
    const batch = resolvedEntries.slice(i, i + DB_CONCURRENCY);

    await Promise.all(
      batch.map(async (entry) => {
        const { track, listeningHistory, artists } =
          ingestionHelpers.toSpotifyDTOs(entry, entry.artists);

        await ingestionHelpers.saveHistoryRecords(
          track,
          artists,
          listeningHistory,
          entry,
          userId,
        );
      }),
    );
  }

  return { status: "completed" };
}
