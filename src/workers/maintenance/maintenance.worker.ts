import { Worker } from "bullmq";
import prisma from "@/utils/prisma.util";
import { redisConnection } from "@/lib/redis";
import { maintenanceQueue } from "@/lib/queue";
import { enqueueTrackMerges } from "../merger/processor";
import { fuzzyMatchDuration } from "../lastfmEnrichment/processor";
import { updateTrackWithDuration } from "@/models/track";
import { enqueueArtistsMerge } from "../merger/mergeArtists";
import { processTrackMerge } from "../merger/processor";
import { processArtistMerge } from "../merger/mergeArtists";
import { dedupeUserHistory } from "../dedupeAndEnrich/dedupe";
import { idleOptions } from "../shared/idleOptions";
import { deleteUserData } from "../userDeletion/deleteUserData";

let REPEAT;
const NODE_ENV = process.env.NODE_ENV;
const DURATION_TOLERANCE_MS = 50_000;
const MAX_GROUPS_PER_RUN = 500;
const norm = (s: string) => s.trim().toLowerCase();

export const enqueueNameMatchedMerges = async () => {
  const groups = await prisma.$queryRaw<{ title: string; albumName: string }[]>`
  SELECT lower(trim("trackName")) AS title,
         lower(trim("albumName")) as albumName
  FROM "Track"
  WHERE "durationMs" > 0 
  GROUP BY lower(trim("trackName")), lower(trim("albumName"))
  HAVING count(*) > 1
  LIMIT ${MAX_GROUPS_PER_RUN}
`;

  console.log(groups);

  let pairs = 0;

  for (const g of groups) {
    const tracks = await prisma.track.findMany({
      where: {
        trackName: { equals: g.title, mode: "insensitive" },
        albumName: g.albumName,
        durationMs: { gt: 0 },
      },
      select: {
        id: true,
        durationMs: true,
        artists: { select: { name: true } },
      },
    });

    console.log(g, "and its tracks", tracks);

    for (let i = 0; i < tracks.length; i++) {
      for (let j = i + 1; j < tracks.length; j++) {
        const x = tracks[i]!;
        const y = tracks[j]!;

        if (Math.abs(x.durationMs - y.durationMs) > DURATION_TOLERANCE_MS) {
          continue;
        }

        const xArtists = new Set(x.artists.map((a) => norm(a.name)));

        if (!y.artists.some((a) => xArtists.has(norm(a.name)))) {
          console.log(xArtists, y.artists);
          continue;
        }
        const yArtists = y.artists.map((a) => norm(a.name));

        await enqueueTrackMerges(x.id, [y.id]);
        await enqueueArtistsMerge([...xArtists], yArtists);

        pairs++;
      }
    }
  }

  console.log(
    `[sweep] groups=${groups.length}, ${groups.map((g) => g.title)} merge candidates=${pairs}`,
  );
};

export const enrichMissingDurationTracks = async () => {
  const tracks = await prisma.track.findMany({
    where: {
      durationMs: 0,
    },
    include: { artists: true },
  });

  for (const track of tracks) {
    const seconds = await fuzzyMatchDuration(track);
    if (!seconds) continue;
    const updated = await updateTrackWithDuration(track.id, seconds);
  }
};
export interface DuplicateArtistGroup {
  normalizedName: string;
  count: number;
  artistIds: string[];
  names: string[];
}

export interface FindDuplicatedArtistsOptions {
  cursor?: string | null;
  limit?: number;
}

export const findDuplicatedArtists = async ({
  cursor = null,
  limit = 50,
}: FindDuplicatedArtistsOptions = {}): Promise<{
  items: DuplicateArtistGroup[];
  nextCursor: string | null;
}> => {
  const rows = await prisma.$queryRaw<
    Array<{
      normalized_name: string;
      count: bigint;
      artist_ids: string[];
      names: string[];
    }>
  >`
    SELECT
    LOWER(TRIM("name")) AS normalized_name,
    COUNT(*) AS count,
    ARRAY_AGG("id" ORDER BY "id") AS artist_ids,
    ARRAY_AGG("name" ORDER BY "id") AS names
  FROM "Artist"
  WHERE (${cursor}::text IS NULL OR LOWER(TRIM("name")) > ${cursor}::text)
  GROUP BY LOWER(TRIM("name"))
  HAVING COUNT(*) > 1
  ORDER BY normalized_name
  LIMIT ${limit}
`;

  const items: DuplicateArtistGroup[] = rows.map((row) => ({
    normalizedName: row.normalized_name,
    count: Number(row.count),
    artistIds: row.artist_ids,
    names: row.names,
  }));

  const nextCursor =
    items.length === limit ? items[items.length - 1]!.normalizedName : null;

  return { items, nextCursor };
};

export const runDuplicateArtistSweep = async () => {
  let cursor: string | null = null;

  do {
    const page = await findDuplicatedArtists({ cursor, limit: 50 });

    for (const group of page.items) {
      await enqueueArtistsMerge(group.names, group.names);
    }

    cursor = page.nextCursor;
  } while (cursor !== null);
};

export const maintenanceWorker = new Worker(
  maintenanceQueue.name,
  async (job) => {
    switch (job.name) {
      case "delete-user":
        return deleteUserData(job.data.userId);
      case "merge-tracks":
        return processTrackMerge(job.data);
      case "merge-artists":
        return processArtistMerge(job.data);
      case "dedupe-history":
        return dedupeUserHistory(job.data.userId);
      case "sweep":
        await enrichMissingDurationTracks();
        await enqueueNameMatchedMerges();
        await runDuplicateArtistSweep();
        return;
      default:
        throw new Error(`Unknown maintenance job: ${job.name}`);
    }
  },
  {
    concurrency: 1,
    connection: redisConnection,
    lockDuration: 120_000,
    ...idleOptions,
  },
);

maintenanceWorker.on("failed", (job, err) =>
  console.error(`[maintenance] job ${job?.id} failed: ${err.message}`),
);
maintenanceWorker.on("error", (err) =>
  console.error("[maintenance] worker error", err),
);

REPEAT =
  NODE_ENV === "production"
    ? 6 * 60 * 60 * 1000 // 6 hours
    : 10 * 60 * 1000;

export const scheduleTrackSweep = () =>
  maintenanceQueue.upsertJobScheduler(
    "sweep",
    { every: REPEAT },
    { name: "sweep" },
  );
