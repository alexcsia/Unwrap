import { LastfmRateLimitError } from "@/errors/lastfmRateLimitError";
import { lastfmGate } from "@/lib/rateGate";
import { DelayedError, type Job } from "bullmq";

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

export const lastfmFetch = async (
  fetchFn: typeof fetch,
  url: string,
  init?: RequestInit,
): Promise<Response> => {
  const blocked = await lastfmGate.blockedFor();

  if (blocked > 0) {
    throw new LastfmRateLimitError(String(Math.ceil(blocked / 1000)));
  }

  await lastfmGate.pace();

  const blockedAgain = await lastfmGate.blockedFor();

  if (blockedAgain > 0) {
    throw new LastfmRateLimitError(String(Math.ceil(blockedAgain / 1000)));
  }

  const res = await fetchFn(url, init);

  if (res.status === 429) {
    const waitMs = getRetryAfterMs(res.headers.get("retry-after"));

    await lastfmGate.block(waitMs);

    throw new LastfmRateLimitError(String(Math.ceil(waitMs / 1000)));
  }

  return res;
};

export const delayForLastfm = async (
  job: Job,
  token?: string,
): Promise<never> => {
  const ms =
    Math.max(await lastfmGate.blockedFor(), 1000) + Math.random() * 2000;

  await job.moveToDelayed(Date.now() + ms, token);

  throw new DelayedError();
};
