import { beforeEach, describe, expect, it, mock } from "bun:test";

import { createSpotifyPoller } from "../spotify/spotifyPoller";
import type { SpotifyConnection } from "@/models/connectedPlatforms/types";

const fetchRecentTracks = mock();
const redisSet = mock();
const redisGet = mock();
const redisDel = mock();

const findKnownPlatformTracks = mock();
const findKnownPlatformArtists = mock();
const findKnownTrackISRCs = mock();

const saveArtists = mock();
const saveTracks = mock();
const enqueueDedupe = mock();

const spotifyPoller = createSpotifyPoller({
  fetchRecentTracks: fetchRecentTracks as any,
  cache: {
    set: redisSet as any,
    get: redisGet as any,
    del: redisDel as any,
  },
  findKnownPlatformTracks: findKnownPlatformTracks as any,
  findKnownPlatformArtists: findKnownPlatformArtists as any,
  findKnownTrackISRCs: findKnownTrackISRCs as any,
  saveArtists: saveArtists as any,
  saveTracks: saveTracks as any,
  enqueueDedupe: enqueueDedupe as any,
});

const spotifyConnection: SpotifyConnection = {
  id: "connection-1",
  userId: "user-1",
  connectedAt: new Date("2026-01-01T12:00:00Z"),
  platformName: "spotify",
  platformUserId: "spotify-user-1",
  accessToken: "access-token",
  refreshToken: "refresh-token",
  expiresAt: new Date("2027-01-01T12:00:00Z"),
};

const track = {
  userId: "user-1",
  platformTrackId: "spotify-track-1",
  platformName: "spotify",
  trackName: "Track 1",
  albumName: "Album 1",
  durationMs: 180000,
  playedAt: new Date("2026-01-01T12:00:00Z"),
  source: "spotify",
  metadata: null,
  isrc: "USABC1234567",
  uploadedAt: new Date("2026-01-01T12:01:00Z"),
  artists: [
    {
      platformId: "spotify-artist-1",
      name: "Artist 1",
    },
  ],
};

const knownPlatformTrack = {
  id: "platform-track-record-1",
  trackId: "track-1",
  platformTrackId: "spotify-track-1",
};

const knownPlatformArtist = {
  id: "platform-artist-record-1",
  artistId: "artist-1",
  platformArtistId: "spotify-artist-1",
};

const knownTrackISRC = {
  trackId: "track-1",
  value: "USABC1234567",
};

const savedArtist = {
  id: "artist-1",
  name: "Artist 1",
  platformId: "spotify-artist-1",
};

beforeEach(() => {
  fetchRecentTracks.mockReset();
  redisSet.mockReset();
  redisGet.mockReset();
  redisDel.mockReset();

  findKnownPlatformTracks.mockReset();
  findKnownPlatformArtists.mockReset();
  findKnownTrackISRCs.mockReset();

  saveArtists.mockReset();
  saveTracks.mockReset();
  enqueueDedupe.mockReset();

  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue("OK");
  redisDel.mockResolvedValue(1);

  fetchRecentTracks.mockResolvedValue([track]);

  findKnownPlatformTracks.mockResolvedValue([]);
  findKnownPlatformArtists.mockResolvedValue([]);
  findKnownTrackISRCs.mockResolvedValue([]);

  saveArtists.mockResolvedValue([savedArtist]);
  saveTracks.mockResolvedValue(undefined);
  enqueueDedupe.mockResolvedValue(undefined);
});

describe("spotifyPoller", () => {
  it("fetches recent tracks using the current cursor", async () => {
    redisGet.mockResolvedValue("123456");

    await spotifyPoller(spotifyConnection);

    expect(fetchRecentTracks).toHaveBeenCalledWith(spotifyConnection, "123456");
  });

  it("passes undefined when no cursor exists", async () => {
    redisGet.mockResolvedValue(null);

    await spotifyPoller(spotifyConnection);

    expect(fetchRecentTracks).toHaveBeenCalledWith(
      spotifyConnection,
      undefined,
    );
  });

  it("does nothing when there are no new tracks", async () => {
    fetchRecentTracks.mockResolvedValue([]);

    await spotifyPoller(spotifyConnection);

    expect(findKnownPlatformTracks).not.toHaveBeenCalled();
    expect(findKnownPlatformArtists).not.toHaveBeenCalled();
    expect(findKnownTrackISRCs).not.toHaveBeenCalled();
    expect(saveArtists).not.toHaveBeenCalled();
    expect(saveTracks).not.toHaveBeenCalled();
    expect(enqueueDedupe).not.toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalled();
  });

  it("looks up known platform tracks", async () => {
    await spotifyPoller(spotifyConnection);

    expect(findKnownPlatformTracks).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          platformTrackId: {
            in: ["spotify-track-1"],
          },
          platformName: "spotify",
        },
      }),
    );
  });

  it("looks up known platform artists", async () => {
    await spotifyPoller(spotifyConnection);

    expect(findKnownPlatformArtists).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          platformArtistId: {
            in: ["spotify-artist-1"],
          },
          platformName: "spotify",
        },
      }),
    );
  });

  it("looks up known ISRC identifiers", async () => {
    await spotifyPoller(spotifyConnection);

    expect(findKnownTrackISRCs).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          type: "ISRC",
          value: {
            in: ["USABC1234567"],
          },
        },
      }),
    );
  });

  it("saves artists using the known platform artists", async () => {
    findKnownPlatformArtists.mockResolvedValue([knownPlatformArtist]);

    await spotifyPoller(spotifyConnection);

    expect(saveArtists).toHaveBeenCalledWith(track.artists, [
      knownPlatformArtist,
    ]);
  });

  it("saves tracks with the bulk lookup results and saved artists", async () => {
    findKnownPlatformTracks.mockResolvedValue([knownPlatformTrack]);
    findKnownPlatformArtists.mockResolvedValue([knownPlatformArtist]);
    findKnownTrackISRCs.mockResolvedValue([knownTrackISRC]);

    await spotifyPoller(spotifyConnection);

    expect(saveTracks).toHaveBeenCalledWith(
      [track],
      [knownPlatformTrack],
      [knownTrackISRC],
      [savedArtist],
      "user-1",
    );
  });

  it("deduplicates tracks before looking them up", async () => {
    fetchRecentTracks.mockResolvedValue([
      track,
      {
        ...track,
        trackName: "Duplicate Track",
      },
    ]);

    await spotifyPoller(spotifyConnection);

    expect(findKnownPlatformTracks).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          platformTrackId: {
            in: ["spotify-track-1"],
          },
        }),
      }),
    );
  });

  it("deduplicates artists before looking them up", async () => {
    fetchRecentTracks.mockResolvedValue([
      track,
      {
        ...track,
        platformTrackId: "spotify-track-2",
      },
    ]);

    await spotifyPoller(spotifyConnection);

    expect(findKnownPlatformArtists).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          platformArtistId: {
            in: ["spotify-artist-1"],
          },
        }),
      }),
    );
  });

  it("advances the cursor using the latest track's playedAt plus duration", async () => {
    const olderTrack = {
      ...track,
      platformTrackId: "spotify-track-old",
      playedAt: new Date("2026-01-01T10:00:00Z"),
      durationMs: 120000,
    };

    const latestTrack = {
      ...track,
      platformTrackId: "spotify-track-latest",
      playedAt: new Date("2026-01-01T12:00:00Z"),
      durationMs: 180000,
    };

    fetchRecentTracks.mockResolvedValue([olderTrack, latestTrack]);

    await spotifyPoller(spotifyConnection);

    const expectedCursor =
      latestTrack.playedAt.getTime() + latestTrack.durationMs;

    expect(redisSet).toHaveBeenCalledWith(
      "spotify-cursor:user-1",
      String(expectedCursor),
    );
  });
});
