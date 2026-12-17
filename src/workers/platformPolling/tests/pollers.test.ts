// import { beforeEach, describe, expect, it, mock, test } from "bun:test";
// import { createSpotifyPoller } from "../spotify/spotifyPoller";
// import type { SpotifyConnection } from "@/models/connectedPlatforms/types";
// import { createLastfmPoller } from "../lastfm/lastfmPoller";
// import { saveListeningHistory } from "@/models/listeningHistory.model";

// const fetchRecentTracks = mock();
// const redisSet = mock();
// const redisDel = mock();
// const redisGet = mock();
// const findOrCreateArtist = mock();
// const connectArtistsAndTrack = mock();
// const findOrCreateTrack = mock();
// const prismaTransaction = mock();

// const spotifyPoller = createSpotifyPoller({
//   fetchRecentTracks: fetchRecentTracks as any,
//   cache: {
//     set: redisSet as any,
//     get: redisGet as any,
//     del: redisDel as any,
//   },

//   findOrCreateArtist: findOrCreateArtist,
//   connectArtistsAndTrack: connectArtistsAndTrack,
//   saveListeningHistory: saveListeningHistory as any,
//   transaction: prismaTransaction as any,
// });

// const lastfmPoller = createLastfmPoller({
//   cache: {
//     set: redisSet as any,
//     get: redisGet as any,
//     del: redisDel as any,
//   },
//   getUserRecentTracks: fetchRecentTracks as any,
//   saveListeningHistory: saveListeningHistory as any,
//   transaction: prismaTransaction as any,
// });

// const respectRateLimit = mock();
// const checkRateLimited = mock();

// const spotifyConnection: SpotifyConnection = {
//   id: "1234",
//   userId: "user-1",
//   connectedAt: "2026-01-01T12:00:00Z" as unknown as Date,
//   platformName: "spotify",
//   platformUserId: "123",
//   accessToken: "access",
//   refreshToken: "refresh",
//   expiresAt: "2026-01-01T12:00:00Z" as unknown as Date,
// };

// const tracks = {
//   trackName: "Track 1",
//   platformName: "spotify",
//   playedAt: "2026-01-01T12:00:00Z",
//   source: "spotify",
//   uploadedAt: "2026-01-01T12:01:00Z",
//   artists: [{ id: "artist-1", name: "Artist 1" }],
// } as any;

// beforeEach(() => {
//   fetchRecentTracks.mockReset();
//   redisSet.mockReset();
//   redisDel.mockReset();
//   redisGet.mockReset();
//   respectRateLimit.mockReset();
//   checkRateLimited.mockReset();
//   findOrCreateArtist.mockReset();
//   connectArtistsAndTrack.mockReset();
//   findOrCreateTrack.mockReset();
//   //   saveListeningHistory.mockReset();
//   prismaTransaction.mockReset();

//   respectRateLimit.mockResolvedValue(undefined);
//   redisSet.mockResolvedValue("OK");
//   redisDel.mockResolvedValue(1);
//   redisGet.mockResolvedValue(null);
//   fetchRecentTracks.mockResolvedValue([tracks]);
//   findOrCreateTrack.mockResolvedValue({ id: "track-1" });
//   findOrCreateArtist.mockResolvedValue([{ id: "artist-1" }]);
//   connectArtistsAndTrack.mockResolvedValue(undefined);
//   //   saveListeningHistory.mockResolvedValue(undefined);
//   prismaTransaction.mockImplementation(async (fn: () => Promise<unknown>) =>
//     fn(),
//   );
// });

// describe("pollers integration test", () => {
//   it("deduplicates ", async () => {
//     await spotifyPoller(spotifyConnection);

//     expect(fetchRecentTracks).toHaveBeenCalledWith(
//       spotifyConnection,
//       undefined,
//     );

//     expect(findOrCreateTrack).toHaveBeenCalledWith(tracks, "spotify");

//     expect(saveListeningHistory).toHaveBeenCalledWith(
//       expect.objectContaining({
//         platformName: "spotify",
//         playedAt: tracks.playedAt,
//       }),
//       "track-1",
//       "user-1",
//     );

//     // expect(redisSet).toHaveBeenCalledWith(
//     //   "spotify-cursor:user-1",
//     //   new Date(tracks.playedAt).getTime().toString(),
//     //   "EX",
//     //   7 * 24 * 60 * 60,
//     // );
//   });
// });
