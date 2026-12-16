import { ApiError } from "@/errors/ApiError";
import { historyQueue } from "@/lib/queue";
import { spotifyAdapter } from "./spotifyAdapter";

export const createSpotifyEntriesProcessor = (queue: typeof historyQueue) => {
  return async (rawEntries: any[], userId: string, BATCH_SIZE = 1000) => {
    if (!userId) {
      throw new ApiError(500, "UNAUTHORIZED", "User ID is undefined");
    }
    if (!rawEntries || !Array.isArray(rawEntries) || rawEntries.length === 0) {
      console.error(`[ERROR] No entries found for user ${userId}`);
      return;
    }

    for (let i = 0; i < rawEntries.length; i += BATCH_SIZE) {
      const batch = rawEntries.slice(i, i + BATCH_SIZE);
      console.log(batch.length, "entries in batch", i);
      const validEntries = batch
        .filter((raw) => Boolean(raw.spotify_track_uri))
        .map((raw) => ({
          spotify_track_uri: raw.spotify_track_uri,
          platformName: spotifyAdapter.platformName,
          master_metadata_track_name:
            raw.master_metadata_track_name || "Unknown Track",
          master_metadata_album_album_name:
            raw.master_metadata_album_album_name || "Unknown Album",
          ms_played: raw.ms_played || 0,
          source: "spotify_upload",
          isrc: raw.isrc ?? null,
          metadata: raw,
          ts: raw.ts,
          uploadedAt: new Date().toISOString(),
          master_metadata_album_artist_name:
            raw.master_metadata_album_artist_name || "Unknown Artist",
        }));

      if (validEntries.length === 0) continue;

      const jobs = [
        {
          name: "history-ingestion",
          data: {
            userId,
            entries: validEntries,
            platform: spotifyAdapter.platformName,
          },
          opts: {
            removeOnComplete: true,
            removeOnFail: { count: 1000 },
            attempts: 3,
            backoff: { type: "exponential", delay: 2000 },
          },
        },
      ];

      const createdJobs = await queue.addBulk(jobs);
    }
  };
};
