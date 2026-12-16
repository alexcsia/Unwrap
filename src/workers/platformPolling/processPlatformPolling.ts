import workerUtils from "../shared";
import { getPlatformAdapter as defaultGetPlatformAdapter } from "@/platforms/registry";
import { getPlatformConnection as defaultGetPlatformConnection } from "@/models/connectedPlatforms/connectedPlatforms.model";
import { DelayedError, type Job } from "bullmq";
import type { pollerData } from "../types";
import type { WorkerUtils } from "../shared";
import { spotifyGate, lastfmGate } from "@/lib/rateGate";
import { SpotifyRateLimitError } from "@/errors/spotifyRateLimitError";
import { LastfmRateLimitError } from "@/errors/lastfmRateLimitError";

export const CURSOR_TTL = 7 * 24 * 60 * 60; // 7 days

const gates = {
  spotify: spotifyGate,
  lastfm: lastfmGate,
} as const;

const delayJob = async (
  job: Job,
  token: string | undefined,
  ms: number,
): Promise<never> => {
  const jitter = Math.random() * 2000;
  await job.moveToDelayed(Date.now() + Math.max(ms, 1000) + jitter, token);
  throw new DelayedError();
};

export type PlatformPollingDeps = {
  utils: WorkerUtils;
  getPlatformAdapter: typeof defaultGetPlatformAdapter;
  getPlatformConnection: typeof defaultGetPlatformConnection;
};

export const createPlatformPollingProcessor = (
  overrides: Partial<PlatformPollingDeps> = {},
) => {
  return async (job: Job<pollerData>, token?: string) => {
    const deps: PlatformPollingDeps = {
      utils: overrides.utils ?? workerUtils,
      getPlatformConnection:
        overrides.getPlatformConnection ?? defaultGetPlatformConnection,
      getPlatformAdapter:
        overrides.getPlatformAdapter ?? defaultGetPlatformAdapter,
    };

    const { userId, platform } = job.data;
    const gate = gates[platform as keyof typeof gates];

    const blocked = gate ? await gate.blockedFor() : 0;
    if (blocked > 0) return delayJob(job, token, blocked);

    try {
      const connection = await deps.getPlatformConnection(userId, platform);
      const adapter = deps.getPlatformAdapter(platform);

      if (!adapter.poll) return;

      await adapter.poll(connection);
    } catch (error: any) {
      if (
        error instanceof SpotifyRateLimitError ||
        error instanceof LastfmRateLimitError
      ) {
        const secs = Number((error as any).retryAfter ?? 1);
        const ms = (Number.isFinite(secs) && secs > 0 ? secs : 1) * 1000;
        await gate?.block(ms);
        return delayJob(job, token, ms);
      }

      console.error(`[Job ${job.id}] Fatal error: ${error.message}`);
      throw error;
    }
  };
};

export const processPlatformPolling = createPlatformPollingProcessor();
