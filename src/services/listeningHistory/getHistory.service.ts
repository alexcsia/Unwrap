import { ApiError } from "@/errors/ApiError";
import type { Platform } from "@/models/connectedPlatforms/types";
import prisma from "@/utils/prisma.util";

export const getHistoryService = async (userId: string, platform: Platform) => {
  const rows = await getRecentListeningHistory(userId);
  return rows;
};

export const getRecentListeningHistory = async (userId: string) => {
  try {
    const rows = await prisma.$queryRaw`
  SELECT ARRAY_AGG(DISTINCT a.name) AS "artistsNames",
  t."trackName",
  lh."playedAt"
  FROM "ListeningHistory" lh
  JOIN "Track" t
  ON lh."trackId" = t.id
  JOIN "_TrackArtists" ta
  ON ta."B" = t.id
  JOIN "Artist" a
  ON a.id = ta."A"
  WHERE lh."userId" = ${userId}
  GROUP BY lh.id, t.id, t."trackName", lh."playedAt"
  ORDER BY lh."playedAt" DESC
  LIMIT 10
  `;

    return rows;
  } catch (err: any) {
    console.log(err);
    throw new ApiError(
      500,
      "DEFAULT",
      "Error when querying for user's recent listening history",
    );
  }
};
