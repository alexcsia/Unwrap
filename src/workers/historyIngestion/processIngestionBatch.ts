import { UnrecoverableError, type Job } from "bullmq";
import { getPlatformAdapter } from "@/platforms/registry";
import * as ingestionHelpers from "./helpers";
import type { IngestBatchJobData } from "../types";

export const processIngestBatch = async (job: Job<IngestBatchJobData>) => {
  const { userId, platform, entries } = job.data;

  const adapter = getPlatformAdapter(platform);

  if (!adapter.ingestHistory) {
    throw new UnrecoverableError(`${platform} cannot ingest history`);
  }

  const uploadEntries = entries.map((raw) =>
    ingestionHelpers.toUploadData(userId, raw),
  );

  try {
    if (platform.toLowerCase() === "spotify") {
      console.log(
        `[Spotify] Fetching metadata for batch of ${uploadEntries.length} tracks`,
      );

      await ingestionHelpers.fetchAndCacheSpotifyArtists(uploadEntries);
    }

    const result = await adapter.ingestHistory(userId, uploadEntries);

    if (result.status === "retry") {
      throw new Error("retry");
    }
  } catch (error) {
    console.log("Error when ingesting batches");
    throw error;
  }
};
