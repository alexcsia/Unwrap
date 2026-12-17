import { UnrecoverableError, type Job } from "bullmq";
import type { IngestBatchJobData } from "../types";
import { getPlatformAdapter } from "@/platforms/registry";
import { toUploadData, fetchAndCacheSpotifyArtists } from "./helpers";

export type IngestBatchDeps = {
  getPlatformAdapter: typeof getPlatformAdapter;
  toUploadData: typeof toUploadData;
  fetchAndCacheSpotifyArtists: typeof fetchAndCacheSpotifyArtists;
};

const defaultDeps: IngestBatchDeps = {
  getPlatformAdapter,
  toUploadData,
  fetchAndCacheSpotifyArtists,
};

export const createProcessIngestBatch = (
  deps: IngestBatchDeps = defaultDeps,
) => {
  return async (job: Job<IngestBatchJobData>): Promise<void> => {
    const { userId, platform, entries } = job.data;

    const adapter = deps.getPlatformAdapter(platform);

    if (!adapter.ingestHistory) {
      throw new UnrecoverableError(`${platform} cannot ingest history`);
    }

    const uploadEntries = entries.map((raw) => deps.toUploadData(userId, raw));

    try {
      if (platform.toLowerCase() === "spotify") {
        console.log(
          `[Spotify] Fetching metadata for batch of ${uploadEntries.length} tracks`,
        );
        await deps.fetchAndCacheSpotifyArtists(uploadEntries);
      }

      const result = await adapter.ingestHistory(userId, uploadEntries);

      if (result.status === "retry") {
        throw new Error("retry");
      }
    } catch (error) {
      console.error(
        `[History] Error ingesting batch ${job.id} for ${platform}`,
        error,
      );
      throw error;
    }
  };
};

export const processIngestBatch = createProcessIngestBatch();
