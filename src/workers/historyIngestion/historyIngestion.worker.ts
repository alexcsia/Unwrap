import { Worker, type Job } from "bullmq";
import { redisConnection } from "@/lib/redis";
import type {
  HistoryJobData,
  ImportUploadJobData,
  IngestBatchJobData,
} from "../types";
import { processIngestBatch } from "./processIngestionBatch";
import { processUploadImport } from "./processUploadImport";
import { idleOptions } from "../shared/idleOptions";

export const historyWorker = new Worker<HistoryJobData>(
  "history-ingestion",
  async (job) => {
    switch (job.name) {
      case "import-upload":
        return processUploadImport(job as Job<ImportUploadJobData>);
      case "ingest-batch":
        return processIngestBatch(job as Job<IngestBatchJobData>);
      default:
        throw new Error(`Unknown history job: ${job.name}`);
    }
  },
  {
    connection: redisConnection,
    concurrency: 1,
    limiter: {
      max: 2,
      duration: 1000,
    },
    lockDuration: 120_000,
    ...idleOptions,
  },
);

historyWorker.on("completed", (job) =>
  console.log(`[history] ${job.name} ${job.id} completed`),
);
historyWorker.on("failed", (job, err) =>
  console.error(`[history] ${job?.name} ${job?.id} failed: ${err.message}`),
);
historyWorker.on("error", (err) =>
  console.error("[history] worker error", err),
);
