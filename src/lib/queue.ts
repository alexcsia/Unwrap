import { Queue } from "bullmq";
import { redisConnection } from "./redis";

import type { HistoryJobData } from "@/workers/types";

export const historyQueue = new Queue<HistoryJobData>("history-ingestion", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5_000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  },
});
export const deleteQueue = new Queue("delete-user", {
  connection: redisConnection,
});
export const pollQueue = new Queue("platform-poll", {
  connection: redisConnection,
});

export type MusicBrainzJobData = {
  trackId: string;
  mbid?: string;
  userId?: string;
};

export const musicBrainzQueue = new Queue<MusicBrainzJobData>("musicbrainz", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 5,
    backoff: {
      type: "exponential",
      delay: 5_000,
    },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  },
});

export const lastfmQueue = new Queue("lastfm", {
  connection: redisConnection,
});

export type MergeTrackJobData = { a: string; b: string };
export type MergeArtistJobData = {
  artistNames: string[];
  otherArtistNames: string[];
};

export const maintenanceQueue = new Queue("maintenance", {
  connection: redisConnection,
  defaultJobOptions: {
    removeOnComplete: { age: 3600 },
    removeOnFail: { age: 24 * 3600 },
    attempts: 3,
    backoff: { type: "exponential", delay: 5_000 },
  },
});
