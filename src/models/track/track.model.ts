import prisma from "@/utils/prisma.util";
import type { SpotifyTrackDTO } from "@/platforms/spotify/types";
import type { Track, Artist } from "@prisma/client";
import { Prisma } from "@prisma/client";
import type {
  FindTopTracksParams,
  TopTrackRow,
  FindOrCreateTrackInput,
} from "./types";

export const findOrCreateTrack = async (
  track: SpotifyTrackDTO,
  platformName: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<Track> => {
  const existingPlatformTrack = await db.platformTrack.findUnique({
    where: {
      platformName_platformTrackId: {
        platformName,
        platformTrackId: track.platformTrackId,
      },
    },
    include: {
      track: true,
    },
  });

  if (existingPlatformTrack) {
    return existingPlatformTrack.track;
  }

  if (track.isrc) {
    const existingTrack = await db.track.findFirst({
      where: {
        identifiers: {
          some: { type: "ISRC", value: track.isrc },
        },
      },
    });

    if (existingTrack) {
      return db.platformTrack
        .create({
          data: {
            trackId: existingTrack.id,
            platformName,
            platformTrackId: track.platformTrackId,
          },
        })
        .then(() => existingTrack);
    }
  }

  return db.track.create({
    data: {
      trackName: track.trackName,
      albumName: track.albumName,
      durationMs: track.durationMs,
      metadata: {},
      identifiers: track.isrc
        ? {
            create: {
              type: "ISRC",
              value: track.isrc,
              source: platformName,
            },
          }
        : undefined,
      platformTracks: {
        create: {
          platformName,
          platformTrackId: track.platformTrackId,
        },
      },
    },
  });
};

export const connectArtistsAndTrack = async (
  savedTrackEntry: Track,
  savedArtistEntry: Artist[],
  db: Prisma.TransactionClient | typeof prisma = prisma,
) => {
  if (savedArtistEntry.length === 0) return;

  await db.track.update({
    where: {
      id: savedTrackEntry.id,
    },
    data: {
      artists: {
        connect: savedArtistEntry.map((artist) => ({
          id: artist.id,
        })),
      },
    },
  });
};
export const findTopTracks = ({
  userId,
  start,
  end,
  excludedTrackIds,
  excludedArtistIds,
  limit,
  offset,
}: FindTopTracksParams): Promise<TopTrackRow[]> =>
  prisma.$queryRaw<TopTrackRow[]>`
    SELECT
      t.id AS "trackId",
      t."trackName",
      t."albumName",
      COUNT(lh.id) AS "playCount",
      t."durationMs",
      COUNT(*) OVER() AS "totalCount",
      COALESCE(STRING_AGG(DISTINCT a.name, ', '), '') AS "artistNames"
    FROM "ListeningHistory" lh
    JOIN "Track" t ON t.id = lh."trackId"
    JOIN "_TrackArtists" ta ON ta."B" = t.id
    JOIN "Artist" a ON a.id = ta."A"
    WHERE lh."userId" = ${userId}
      AND lh."playedAt" >= ${start}
      AND lh."playedAt" < ${end}
      ${
        excludedTrackIds.length
          ? Prisma.sql`AND t.id <> ALL(${excludedTrackIds}::text[])`
          : Prisma.empty
      }
      ${
        excludedArtistIds.length
          ? Prisma.sql`
            AND NOT EXISTS (
              SELECT 1
              FROM "_TrackArtists" ta2
              JOIN "Artist" a2 ON a2.id = ta2."A"
              WHERE ta2."B" = t.id
                AND a2.id = ANY(${excludedArtistIds}::text[])
            )
          `
          : Prisma.empty
      }
    GROUP BY t.id, t."trackName", t."albumName", t."durationMs"
    ORDER BY COUNT(lh.id) DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

export const createTrack = async (input: FindOrCreateTrackInput) => {
  const savedTrack = await prisma.track.create({
    data: {
      trackName: input.trackName,
      albumName: input.albumName,
      durationMs: input.durationMs!,
      metadata: {},
      platformTracks: {
        create: {
          platformName: input.platformName,
          platformTrackId: input.platformTrackId,
        },
      },
      identifiers: {
        create: input.trackIdentifiers.map((i) => ({
          type: i.type,
          value: i.value,
          source: input.platformName,
        })),
      },
    },
  });
  return savedTrack;
};

export const findFirstTrack = async (
  input: FindOrCreateTrackInput,
): Promise<Track | null> => {
  const matched = await prisma.track.findFirst({
    where: {
      identifiers: { some: { OR: input.trackIdentifiers } },
    },
  });
  return matched;
};

export const updateTrackArtists = async (
  savedTrack: Track,
  savedArtists: Artist[],
) => {
  await prisma.track.update({
    where: { id: savedTrack.id },
    data: {
      artists: {
        set: savedArtists.map((a) => ({ id: a.id })),
      },
    },
  });
};

export const findTrack = (id: string) =>
  prisma.track.findUnique({
    where: { id },
    include: {
      artists: true,
      identifiers: true,
    },
  });

export const updateTrackWithDuration = async (
  trackId: string,
  seconds: string,
) => {
  const track = await prisma.track.update({
    where: { id: trackId },
    data: {
      durationMs: Number(seconds),
    },
    select: {
      identifiers: {
        where: { type: "MBID" },
        select: { value: true },
        take: 1,
      },
    },
  });

  return track;
};
