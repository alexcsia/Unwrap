import prisma from "@/utils/prisma.util";
import type { IdentifierType } from "@prisma/client";
export const batchSaveArtists = async (
  artists: (string | null)[][],
  knownArtistUrlMap: Map<
    string,
    {
      artistId: string;
      artist: {
        id: string;
        name: string;
        imageUrl: string | null;
        genres: string[];
      };
    }
  >,
  knownArtistMbidMap: Map<string, string>,
  knownArtistMap: Map<string, string>,
  userId: string,
) => {
  const artistsToSave = [],
    platformArtistToSave = [],
    identififerToSave = [];

  for (const artist of artists) {
    // artist:[    t.url,
    //     t.artistMbid,
    //     t.artistName, ]
    const existingByUrl = knownArtistUrlMap.get(artist[0]!);
    if (existingByUrl) continue;

    if (artist[1]) {
      const existingByMbid = knownArtistMbidMap.get(artist[1]);
      if (existingByMbid) {
        platformArtistToSave.push({
          artistId: existingByMbid,
          platformName: "lastfm",
          platformArtistId: artist[0]!,
        });
        continue;
      }
    }

    // no platformTrack, no mbid

    const id = crypto.randomUUID();

    artistsToSave.push({
      id: id,
      name: artist[2]!,
    });
    platformArtistToSave.push({
      artistId: id,
      platformName: "lastfm",
      platformArtistId: artist[0]!,
    });

    if (artist[1])
      identififerToSave.push({
        artistId: id,
        type: "MBID" as IdentifierType,
        value: artist[1],
        source: "lastfm",
      });
  }

  await prisma.$transaction([
    prisma.artist.createMany({ data: artistsToSave, skipDuplicates: true }),
    prisma.platformArtist.createMany({
      data: platformArtistToSave,
      skipDuplicates: true,
    }),
    prisma.artistIdentifier.createMany({
      data: identififerToSave,
      skipDuplicates: true,
    }),
  ]);

  return artistsToSave;
};
