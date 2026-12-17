import prisma from "@/utils/prisma.util";
import { Prisma } from "@prisma/client";
import { type LastFmTrack } from "./types";
import { IdentifierType } from "@prisma/client";
import { redisCache } from "@/lib/redis";
import { lastfmQueue } from "@/lib/queue";

export const batchSaveTracks = async (
  tracks: LastFmTrack[],
  knownUrlMap: Map<
    string,
    {
      trackId: string;
      durationMs: number;
      artists: {
        id: string;
        name: string;
        imageUrl: string | null;
        genres: string[];
      }[];
    }
  >,
  knownMbidMap: Map<string, string>,
  artistsToSave: { id: string; name: string }[],
  knownArtistMap: Map<string, string>,
  userId: string,
) => {
  const tracksToSave = [],
    platformTracksToSave = [],
    identififerToSave = [],
    trackArtistLinksToSave = [],
    listeningHistoryToSave = [];
  const fuzzyJobs: string[] = [],
    durationJobs: string[] = [],
    isrcJobs = [];

  const artistIdByName = new Map(artistsToSave.map((a) => [a.name, a.id]));

  const idByUrl = new Map<string, string>();

  for (const track of tracks) {
    const existingByUrl = knownUrlMap.get(track.url);

    if (existingByUrl) {
      if (track.trackMbid && !knownMbidMap.has(track.trackMbid)) {
        identififerToSave.push({
          trackId: existingByUrl.trackId,
          type: "MBID" as IdentifierType,
          value: track.trackMbid,
          source: "lastfm",
        });
        isrcJobs.push(existingByUrl.trackId, track.trackMbid);
      }
      console.log(
        "saving listening history",
        new Date(Number(track.playedAt) * 1000),
        track.trackName,
      );

      listeningHistoryToSave.push({
        userId,
        platformName: "lastfm",
        trackId: existingByUrl.trackId,
        playedAt: new Date(Number(track.playedAt) * 1000),
        source: "lastfm",
        uploadedAt: new Date(),
      });

      if (track.durationMs === 0 || track.durationMs === null) {
        durationJobs.push(existingByUrl.trackId);
      }
      continue;
    }

    if (track.trackMbid) {
      const existingByMbid = knownMbidMap.get(track.trackMbid);
      if (existingByMbid) {
        platformTracksToSave.push({
          trackId: existingByMbid,
          platformName: "lastfm",
          platformTrackId: track.url,
        });
        idByUrl.set(track.url, existingByMbid);

        console.log(
          "saving listening history",
          new Date(Number(track.playedAt) * 1000),
          track.trackName,
        );
        listeningHistoryToSave.push({
          userId,
          platformName: "lastfm",
          trackId: existingByMbid,
          playedAt: new Date(Number(track.playedAt) * 1000),
          source: "lastfm",
          uploadedAt: new Date(),
        });
        isrcJobs.push(existingByMbid);
        if (track.durationMs === 0 || track.durationMs === null) {
          durationJobs.push(existingByMbid);
        }
        continue;
      }
    }

    let trackId = idByUrl.get(track.url);

    if (!trackId) {
      const artistId =
        artistIdByName.get(track.artistName) ??
        knownArtistMap.get(track.artistName);

      if (!artistId) {
        console.warn(
          `[batchSaveTracks] Artist not found for track: ${track.trackName} by ${track.artistName}`,
        );
        continue;
      }

      trackId = crypto.randomUUID();
      idByUrl.set(track.url, trackId);

      tracksToSave.push({
        id: trackId,
        trackName: track.trackName,
        albumName: track.albumName,
        durationMs: 0,
      });
      platformTracksToSave.push({
        trackId,
        platformName: "lastfm",
        platformTrackId: track.url,
      });
      trackArtistLinksToSave.push({ trackId, artistId });

      if (track.trackMbid) {
        identififerToSave.push({
          trackId,
          type: "MBID" as IdentifierType,
          value: track.trackMbid,
          source: "lastfm",
        });
        isrcJobs.push(trackId, track.trackMbid);
        if (track.durationMs === 0 || track.durationMs === null) {
          durationJobs.push(trackId);
        }
      } else {
        fuzzyJobs.push(trackId);
        if (track.durationMs === 0 || track.durationMs === null) {
          durationJobs.push(trackId);
        }
      }
    }
    console.log(
      "saving listening history",
      new Date(Number(track.playedAt) * 1000),
      track.trackName,
    );

    listeningHistoryToSave.push({
      userId,
      platformName: "lastfm",
      trackId,
      playedAt: new Date(Number(track.playedAt) * 1000),
      source: "lastfm",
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

  const results = await prisma.$transaction(transactionOps);

  const listeningHistoryResult = results[3] as { count: number };
  const skipped = listeningHistoryToSave.length - listeningHistoryResult.count;

  if (skipped > 0) {
    console.info(
      `[lastfm] user=${userId} history: inserted=${listeningHistoryResult.count} skipped=${skipped} (already saved)`,
    );
  }

  const failed = fuzzyJobs.length
    ? await redisCache.mget(fuzzyJobs.map((id) => `enrichment:failed:${id}`))
    : [];

  const fuzzyToQueue = fuzzyJobs.filter((_, i) => !failed[i]);

  console.error("music brainz jobs:", fuzzyToQueue.length);
  console.log("duration jobs", durationJobs.length);
  await Promise.all([
    lastfmQueue.addBulk(
      durationJobs.map((trackId) => ({
        name: "fetch-duration",
        data: { trackId },
        opts: { jobId: `duration-${trackId}` },
      })),
    ),
  ]);
};
