import prisma from "@/utils/prisma.util";
import { Prisma } from "@prisma/client";
import { IdentifierType } from "@prisma/client";

export const batchSaveSpotifyTracks = async (
  tracks: {
    userId: string;
    platformTrackId: string;
    platformName: string;
    trackName: string;
    albumName: string;
    durationMs: number;
    playedAt: Date;
    source: string;
    metadata: null;
    isrc: string;
    uploadedAt: Date;
    artists: {
      platformId: string;
      name: string;
    }[];
  }[],
  knownPlatformTracks: {
    platformTrackId: string;
    id: string;
    trackId: string;
  }[],
  knownTrackISRCs: {
    trackId: string;
    value: string;
  }[],
  artistsSaved: {
    id: `${string}-${string}-${string}-${string}-${string}`;
    name: string;
    platformId: string;
  }[],
  userId: string,
) => {
  const tracksToSave = [],
    listeningHistoryToSave = [],
    platformTracksToSave = [],
    identififerToSave = [];
  const trackArtistLinksToSave = [];

  const existingIds = new Map<string, string>();
  const platformIdMap = new Map(
    knownPlatformTracks.map((t) => [t.platformTrackId, t.trackId]),
  );
  const knownIdentifierMap = new Map(
    knownTrackISRCs.map((t) => [t.value, t.trackId]),
  );

  for (const track of tracks) {
    const existingByIdentifier = knownIdentifierMap.get(track.isrc);

    const existingByPlatformId = platformIdMap.get(track.platformTrackId);
    if (existingByPlatformId) {
      if (!existingByIdentifier)
        identififerToSave.push({
          trackId: existingByPlatformId,
          type: "ISRC" as IdentifierType,
          value: track.isrc,
          source: "spotify",
        });

      listeningHistoryToSave.push({
        userId,
        platformName: "spotify",
        trackId: existingByPlatformId,
        playedAt: track.playedAt,
        source: "spotify poller",
        uploadedAt: new Date(),
      });
      continue;
    }

    if (existingByIdentifier) {
      platformTracksToSave.push({
        trackId: existingByIdentifier,
        platformName: "spotify",
        platformTrackId: track.platformTrackId,
      });

      listeningHistoryToSave.push({
        userId,
        platformName: "spotify",
        trackId: existingByIdentifier,
        playedAt: track.playedAt,
        source: "spotify poller",
        uploadedAt: new Date(),
      });
      existingIds.set(track.platformTrackId, existingByIdentifier);

      continue;
    }

    let trackId = existingIds.get(track.platformTrackId);
    if (!trackId) {
      const knownArtistIds = [];
      const artistsSavedMap = new Map(
        artistsSaved.map((a) => [a.platformId, a.id]),
      );
      const trackArtists = track.artists.map((a) => a.platformId);
      for (const artist of trackArtists) {
        const artistId = artistsSavedMap.get(artist);
        if (artistId) knownArtistIds.push(artistId);
      }

      if (knownArtistIds.length < 1) {
        console.warn(
          `[batchSaveTracks] Artist not found for track: ${track.trackName} `,
        );
        continue;
      }

      trackId = crypto.randomUUID();
      existingIds.set(track.platformTrackId, trackId);

      tracksToSave.push({
        id: trackId,
        trackName: track.trackName,
        albumName: track.albumName,
        durationMs: track.durationMs,
      });
      platformTracksToSave.push({
        trackId,
        platformName: "spotify",
        platformTrackId: track.platformTrackId,
      });
      for (const artistId of knownArtistIds)
        trackArtistLinksToSave.push({ trackId, artistId });

      if (track.isrc) {
        identififerToSave.push({
          trackId,
          type: "ISRC" as IdentifierType,
          value: track.isrc,
          source: "spotify",
        });
      }
    }

    listeningHistoryToSave.push({
      userId,
      platformName: "spotify",
      trackId: trackId,
      playedAt: track.playedAt,
      source: "spotify poller",
      uploadedAt: new Date(),
    });
  }

  const transactionOps: Prisma.PrismaPromise<any>[] = [
    prisma.track.createMany({ data: tracksToSave, skipDuplicates: true }),
    prisma.platformTrack.createMany({
      data: platformTracksToSave,
      skipDuplicates: true,
    }),
    prisma.trackIdentifier.createMany({
      data: identififerToSave,
      skipDuplicates: true,
    }),
    prisma.listeningHistory.createMany({
      data: listeningHistoryToSave,
      skipDuplicates: true,
    }),
  ];

  if (trackArtistLinksToSave.length > 0) {
    transactionOps.push(
      prisma.$executeRaw`
      INSERT INTO "_TrackArtists" ("A", "B")
      VALUES ${Prisma.join(
        trackArtistLinksToSave.map(
          (l) => Prisma.sql`(${l.artistId}, ${l.trackId})`,
        ),
      )}
      ON CONFLICT DO NOTHING
    `,
    );
  }

  await prisma.$transaction(transactionOps);
};
