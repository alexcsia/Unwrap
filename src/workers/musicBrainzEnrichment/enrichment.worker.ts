import { Worker } from "bullmq";
import { redisCache, redisConnection } from "@/lib/redis";
import { musicBrainzQueue } from "@/lib/queue";
import { MBProcessor, MusicBrainzRateLimitError } from "./processor";
import { idleOptions } from "../shared/idleOptions";

const processor = MBProcessor();

const HITS_KEY = "mb:ratelimit:hits";
const BASE_PAUSE_MS = 10_000;
const MAX_PAUSE_MS = 5 * 60_000;

export const musicBrainzWorker = new Worker(
  musicBrainzQueue.name,

  async (job) => {
    try {
      return await processor(job);
    } catch (err) {
      if (err instanceof MusicBrainzRateLimitError) {
        const hits = await redisCache.incr(HITS_KEY);
        if (hits === 1) {
          await redisCache.expire(HITS_KEY, 10 * 60);
        }
        const pauseMs = Math.min(
          Math.max(
            err.retryAfterMs,
            BASE_PAUSE_MS * 2 ** Math.min(hits - 1, 5),
          ),
          MAX_PAUSE_MS,
        );
        await musicBrainzQueue.rateLimit(pauseMs);
        throw Worker.RateLimitError();
      }
      throw err;
    }
  },

  {
    connection: redisConnection,
    concurrency: 1,
    limiter: {
      max: 1,
      duration: 1_500,
    },
    lockDuration: 60_000,
    ...idleOptions,
  },
);

musicBrainzWorker.on("completed", (job) => {
  console.log(`[MusicBrainz] Job ${job.id} completed`);
});

musicBrainzWorker.on("failed", (job, err) => {
  console.error(`[MusicBrainz] Job ${job?.id} failed: ${err.message}`);
});

musicBrainzWorker.on("error", (err) => {
  console.error("[MusicBrainz] Worker error:", err);
});
