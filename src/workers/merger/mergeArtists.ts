import { maintenanceQueue, type MergeArtistJobData } from "@/lib/queue";
import prisma from "@/utils/prisma.util";

export const processArtistMerge = async ({
  artistNames,
  otherArtistNames,
}: MergeArtistJobData) => {
  const otherSet = new Set(otherArtistNames.map((name) => name.toLowerCase()));
  const matchingNames = Array.from(
    new Set(
      artistNames
        .map((name) => name.toLowerCase())
        .filter((name) => otherSet.has(name)),
    ),
  );

  if (matchingNames.length === 0) return;

  const artists = await prisma.artist.findMany({
    where: {
      name: {
        in: matchingNames,
        mode: "insensitive",
      },
    },
    select: { id: true },
  });

  if (artists.length < 2) return;

  const [survivorArtist, ...duplicatedArtists] = artists;
  if (!survivorArtist) return;

  const duplicatedIds = duplicatedArtists.map((a) => a.id);
  if (duplicatedIds.length === 0) return;

  await prisma.$transaction(async (tx) => {
    const tracksToUpdate = await tx.track.findMany({
      where: {
        artists: {
          some: { id: { in: duplicatedIds } },
        },
      },
      select: { id: true },
    });

    for (const track of tracksToUpdate) {
      await tx.track.update({
        where: { id: track.id },
        data: {
          artists: {
            connect: { id: survivorArtist.id },
            disconnect: duplicatedIds.map((id) => ({ id })),
          },
        },
      });
    }

    await tx.platformArtist.deleteMany({
      where: { artistId: { in: duplicatedIds } },
    });

    await tx.artist.deleteMany({
      where: { id: { in: duplicatedIds } },
    });
  });
};

export const enqueueArtistsMerge = async (
  artistNames: string[],
  otherArtistNames: string[],
) => {
  if (otherArtistNames.length === 0 || artistNames.length === 0) return;
  console.error(
    "enqueueing artists for merging",
    artistNames,
    otherArtistNames,
  );
  await maintenanceQueue.addBulk([
    {
      name: "merge-artists",
      data: { artistNames, otherArtistNames },
      opts: { jobId: `merge-${artistNames}-${otherArtistNames}` },
    },
  ]);
};
