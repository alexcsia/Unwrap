import { SpotifyRateLimitError } from "@/errors/spotifyRateLimitError";
import { spotifyGate } from "@/lib/rateGate";
import { DelayedError, type Job } from "bullmq";

export type SpotifyRateGate = {
  blockedFor: () => Promise<number>;
  block: (durationMs: number) => Promise<unknown>;
};

const getRetryAfterMs = (header: string | null): number => {
  if (!header) return 1000;

  const seconds = Number(header);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.max(1000, seconds * 1000);
  }

  const dateMs = Date.parse(header);

  if (!Number.isNaN(dateMs)) {
    return Math.max(1000, dateMs - Date.now());
  }

  return 1000;
};

export const spotifyFetch = async (
  fetchFn: typeof fetch,
  url: string,
  init?: RequestInit,
  gate: SpotifyRateGate = spotifyGate,
): Promise<Response> => {
  const blocked = await gate.blockedFor();

  if (blocked > 0) {
    throw new SpotifyRateLimitError(String(Math.ceil(blocked / 1000)));
  }

  const blockedAgain = await gate.blockedFor();

  if (blockedAgain > 0) {
    throw new SpotifyRateLimitError(String(Math.ceil(blockedAgain / 1000)));
  }

  const res = await fetchFn(url, init);

  if (res.status === 429) {
    const waitMs = getRetryAfterMs(res.headers.get("retry-after"));

    await gate.block(waitMs);

    throw new SpotifyRateLimitError(String(Math.ceil(waitMs / 1000)));
  }

  return res;
};

export const delayForSpotify = async (
  job: Job,
  token?: string,
): Promise<never> => {
  const ms =
    Math.max(await spotifyGate.blockedFor(), 1000) + Math.random() * 2000;

  await job.moveToDelayed(Date.now() + ms, token);

  throw new DelayedError();
};
