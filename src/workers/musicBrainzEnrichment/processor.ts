import type { Job } from "bullmq";
import { fuzzySearchHandler } from "./fuzzySearch";
import { fetchTrackISRCs } from "./fetchTrackISRCs";
import { redisCache } from "@/lib/redis";
import { pickBestMatch } from "./fuzzySearch";
import { saveIdentifiers } from "@/models/trackIdentifier.model";
import { UnrecoverableError } from "bullmq";
import type { MusicBrainzJobData } from "@/lib/queue";

export class MusicBrainzNotFoundError extends UnrecoverableError {
  constructor(public readonly url: string) {
    super(`MusicBrainz recording not found: ${url}`);
  }
}

export class MusicBrainzRateLimitError extends Error {
  constructor(
    public readonly retryAfterMs: number,
    public readonly url: string,
  ) {
    super(`MusicBrainz rate limited: ${url}`);
    this.name = "MusicBrainzRateLimitError";
  }
}

export const MUSICBRAINZ_USER_AGENT = process.env.MUSICBRAINZ_USER_AGENT;
if (!MUSICBRAINZ_USER_AGENT)
  throw new Error("MusicBrainz user agent is missing");
const MUSICBRAINZ_BASE = "https://musicbrainz.org/ws/2";

const ISRC_CACHE_TTL_SEC = 30 * 24 * 60 * 60; // 30 days
const NEGATIVE_CACHE_TTL_SEC = 7 * 24 * 60 * 60; // 7 days

export const markSearchFailed = async (trackId: string) => {
  await redisCache.set(
    `enrichment:failed:${trackId}`,
    "1",
    "EX",
    NEGATIVE_CACHE_TTL_SEC,
  );
};

export type MusicBrainzEnrichmentDeps = {
  cache: {
    set: typeof redisCache.set;
    get: typeof redisCache.get;
    del: typeof redisCache.del;
  };
  fetch: typeof fetch;
  saveIdentifiers: typeof saveIdentifiers;
  markSearchFailed: typeof markSearchFailed;
  MUSICBRAINZ_USER_AGENT: string;
  MUSICBRAINZ_BASE: string;
  pickBestMatch: typeof pickBestMatch;
};

const mbDependencies: MusicBrainzEnrichmentDeps = {
  cache: {
    set: redisCache.set.bind(redisCache),
    get: redisCache.get.bind(redisCache),
    del: redisCache.del.bind(redisCache),
  },
  fetch: fetch.bind(globalThis),
  saveIdentifiers: saveIdentifiers,
  markSearchFailed: markSearchFailed,
  MUSICBRAINZ_USER_AGENT: MUSICBRAINZ_USER_AGENT,
  MUSICBRAINZ_BASE: MUSICBRAINZ_BASE,
  pickBestMatch: pickBestMatch,
};

export type TrackToEnrich = {
  id: string;
  mbid: string | null;
  trackName: string;
  duration: number;
  artistsName: string[];
};

export const createProcessor = () => {
  return async (job: Job<MusicBrainzJobData>): Promise<void> => {
    switch (job.name) {
      case "fuzzy-search":
        await fuzzySearchHandler(job.data.trackId, mbDependencies);
        return;

      case "fetch-isrcs":
        if (!job.data.mbid) throw new Error("ISRC fetch job misses mbid");
        await fetchTrackISRCs(job.data.trackId, job.data.mbid, mbDependencies);
        return;

      default:
        throw new Error(`Unknown MusicBrainz job: ${job.name}`);
    }
  };
};

export const MBProcessor = createProcessor;

export const mbFetch = async (
  url: string,
  deps: MusicBrainzEnrichmentDeps,
): Promise<any> => {
  const startedAt = Date.now();
  console.log(
    `[MB request] ${new Date().toISOString()} pid=${process.pid} url=${url}`,
  );

  const res = await deps.fetch(url, {
    headers: {
      "User-Agent": deps.MUSICBRAINZ_USER_AGENT,
      Accept: "application/json",
    },
  });

  console.log(
    `[MB response] status=${res.status} elapsed=${Date.now() - startedAt}ms url=${url}`,
  );

  if (res.status === 503 || res.status === 429) {
    const retryAfter = res.headers.get("Retry-After");
    const reset = res.headers.get("x-ratelimit-reset");

    let waitMs = 1_000;
    const ra = retryAfter?.trim() ? Number(retryAfter) : NaN;
    const rs = reset?.trim() ? Number(reset) : NaN;

    if (Number.isFinite(ra)) waitMs = Math.max(waitMs, ra * 1000);
    if (Number.isFinite(rs)) waitMs = Math.max(waitMs, rs * 1000 - Date.now());

    throw new MusicBrainzRateLimitError(waitMs, url);
  }

  if (res.status === 404) throw new MusicBrainzNotFoundError(url);

  if (res.status >= 400 && res.status < 500) {
    throw new UnrecoverableError(
      `MusicBrainz client error ${res.status} — not retrying`,
    );
  }

  if (!res.ok) {
    throw new Error(`MusicBrainz request failed: ${res.status}`);
  }

  return await res.json();
};
