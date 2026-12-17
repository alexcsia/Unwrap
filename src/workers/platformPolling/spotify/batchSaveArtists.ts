import prisma from "@/utils/prisma.util";

export const batchSaveSpotifyArtists = async (
  uniqueArtists: {
    platformId: string;
    name: string;
  }[],
  knownPlatformArtists: {
    id: string;
    artistId: string;
    platformArtistId: string;
  }[],
) => {
  const platformIdMap = new Map(
    knownPlatformArtists.map((a) => [a.platformArtistId, a.artistId]),
  );

  const artistsToSave = [],
    platformArtistToSave = [],
    artistsReturnObject = [];

  for (const artist of uniqueArtists) {
    const existsByPlatformId = platformIdMap.get(artist.platformId);
    if (existsByPlatformId) {
      continue;
    }

    const id = crypto.randomUUID();

    artistsToSave.push({
      id: id,
      name: artist.name,
    });
    artistsReturnObject.push({
      id: id,
      name: artist.name,
      platformId: artist.platformId,
    });
    platformArtistToSave.push({
      artistId: id,
      platformName: "lastfm",
      platformArtistId: artist.platformId,
    });
  }

  await prisma.$transaction([
    prisma.artist.createMany({ data: artistsToSave, skipDuplicates: true }),
    prisma.platformArtist.createMany({
      data: platformArtistToSave,
      skipDuplicates: true,
    }),
  ]);

  return artistsReturnObject;
};
