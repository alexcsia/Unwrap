import { beforeEach, describe, expect, it, mock } from "bun:test";
import { createLastfmPoller } from "../lastfm/lastfmPoller";
import type { LastfmConnection } from "@/models/connectedPlatforms/types";
import { CURSOR_TTL } from "../constants";

const redisGet = mock();
const redisSet = mock();
const redisDel = mock();

const getUserRecentTracks = mock();
const toLastfmTrack = mock();

const findKnownPlatformTracks = mock();
const findKnownPlatformArtists = mock();
const findKnownTrackMbids = mock();
const findKnownArtistMbids = mock();

const batchSaveArtists = mock();
const batchSaveTracks = mock();
const enqueueDedupe = mock();

const deps = {
  cache: {
    get: redisGet as any,
    set: redisSet as any,
    del: redisDel as any,
  },
  getUserRecentTracks: getUserRecentTracks as any,
  toLastfmTrack: toLastfmTrack as any,
  findKnownPlatformTracks: findKnownPlatformTracks as any,
  findKnownPlatformArtists: findKnownPlatformArtists as any,
  findKnownTrackMbids: findKnownTrackMbids as any,
  findKnownArtistMbids: findKnownArtistMbids as any,
  batchSaveArtists: batchSaveArtists as any,
  batchSaveTracks: batchSaveTracks as any,
  enqueueDedupe: enqueueDedupe as any,
};

const lastfmPoller = createLastfmPoller(deps);

const connection: LastfmConnection = {
  id: "connection-1",
  userId: "user-1",
  platformName: "lastfm",
  platformUsername: "lastfm-user",
  connectedAt: new Date("2026-01-01T12:00:00Z"),
} as LastfmConnection;

const track = {
  url: "https://www.last.fm/music/Artist/_/Track+1",
  trackMbid: "track-mbid-1",
  artistMbid: "artist-mbid-1",
  artistName: "Artist 1",
  trackName: "Track 1",
  albumName: "Album 1",
  durationMs: 180000,
  playedAt: 1767268800000,
};

const artist = [track.url, track.artistMbid, track.artistName];

const knownPlatformTrack = {
  platformTrackId: track.url,
  trackId: "track-1",
  track: {
    durationMs: 180000,
    artists: [{ id: "artist-1", name: "Artist 1" }],
  },
};

const knownPlatformArtist = {
  platformArtistId: "https://www.last.fm/music/Artist",
  artistId: "artist-1",
  artist: {
    id: "artist-1",
    name: "Artist 1",
  },
};

const savedArtists = [
  {
    id: "artist-1",
    name: "Artist 1",
  },
];

const rawRecentTracks = {
  recenttracks: {
    track: [{ name: "Track 1" }],
  },
};

beforeEach(() => {
  redisGet.mockReset();
  redisSet.mockReset();
  redisDel.mockReset();

  getUserRecentTracks.mockReset();
  toLastfmTrack.mockReset();

  findKnownPlatformTracks.mockReset();
  findKnownPlatformArtists.mockReset();
  findKnownTrackMbids.mockReset();
  findKnownArtistMbids.mockReset();

  batchSaveArtists.mockReset();
  batchSaveTracks.mockReset();
  enqueueDedupe.mockReset();

  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue("OK");
  redisDel.mockResolvedValue(1);

  getUserRecentTracks.mockResolvedValue(rawRecentTracks);
  toLastfmTrack.mockReturnValue([track]);

  findKnownPlatformTracks.mockResolvedValue([]);
  findKnownPlatformArtists.mockResolvedValue([]);
  findKnownTrackMbids.mockResolvedValue([]);
  findKnownArtistMbids.mockResolvedValue([]);

  batchSaveArtists.mockResolvedValue(savedArtists);
  batchSaveTracks.mockResolvedValue(undefined);
  enqueueDedupe.mockResolvedValue(undefined);
});

describe("lastfmPoller", () => {
  it("fetches recent tracks using the saved cursor", async () => {
    redisGet.mockResolvedValue("123456");

    await lastfmPoller(connection);

    expect(redisGet).toHaveBeenCalledWith("lastfm-cursor:user-1");

    expect(getUserRecentTracks).toHaveBeenCalledWith("lastfm-user", "123456");
  });

  it("passes null when no cursor exists", async () => {
    redisGet.mockResolvedValue(null);

    await lastfmPoller(connection);

    expect(getUserRecentTracks).toHaveBeenCalledWith("lastfm-user", null);
  });

  it("looks up known platform tracks", async () => {
    await lastfmPoller(connection);

    expect(findKnownPlatformTracks).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          platformName: "lastfm",
          platformTrackId: {
            in: [track.url],
          },
        },
      }),
    );
  });

  it("looks up known platform artists", async () => {
    await lastfmPoller(connection);

    expect(findKnownPlatformArtists).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          platformName: "lastfm",
          platformArtistId: {
            in: ["https://www.last.fm/music/Artist"],
          },
        },
      }),
    );
  });

  it("looks up known track MBIDs", async () => {
    await lastfmPoller(connection);

    expect(findKnownTrackMbids).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          type: "MBID",
          value: {
            in: ["track-mbid-1"],
          },
        },
      }),
    );
  });

  it("looks up known artist MBIDs", async () => {
    await lastfmPoller(connection);

    expect(findKnownArtistMbids).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          type: "MBID",
          value: {
            in: ["https://www.last.fm/music/Artist"],
          },
        },
      }),
    );
  });

  it("skips artist MBID lookup when there are no artist URLs", async () => {
    toLastfmTrack.mockReturnValue([
      {
        ...track,
        url: "",
      },
    ]);

    await lastfmPoller(connection);

    expect(findKnownArtistMbids).not.toHaveBeenCalled();
  });

  it("passes known artist maps to batchSaveArtists", async () => {
    findKnownPlatformArtists.mockResolvedValue([knownPlatformArtist]);

    findKnownArtistMbids.mockResolvedValue([
      {
        artistId: "artist-1",
        value: "https://www.last.fm/music/Artist",
      },
    ]);

    await lastfmPoller(connection);

    expect(batchSaveArtists).toHaveBeenCalledTimes(1);

    const [artists, knownUrlMap, knownMbidMap, knownArtistMap, userId] =
      batchSaveArtists.mock.calls[0] as any[];

    expect(artists).toEqual([artist]);
    expect(knownUrlMap).toBeInstanceOf(Map);
    expect(knownUrlMap.get("https://www.last.fm/music/Artist")).toEqual({
      artistId: "artist-1",
      artist: knownPlatformArtist.artist,
    });
    expect(knownMbidMap.get("https://www.last.fm/music/Artist")).toBe(
      "artist-1",
    );
    expect(knownArtistMap.get("Artist 1")).toBe("artist-1");
    expect(userId).toBe("user-1");
  });

  it("passes known track maps and saved artists to batchSaveTracks", async () => {
    findKnownPlatformTracks.mockResolvedValue([knownPlatformTrack]);

    findKnownTrackMbids.mockResolvedValue([
      {
        trackId: "track-1",
        value: "track-mbid-1",
      },
    ]);

    await lastfmPoller(connection);

    expect(batchSaveTracks).toHaveBeenCalledTimes(1);

    const [
      tracks,
      knownUrlMap,
      knownMbidMap,
      artistsToSave,
      knownArtistMap,
      userId,
    ] = batchSaveTracks.mock.calls[0] as any[];

    expect(tracks).toEqual([track]);
    expect(knownUrlMap).toBeInstanceOf(Map);
    expect(knownUrlMap.get(track.url)).toEqual({
      trackId: "track-1",
      durationMs: 180000,
      artists: knownPlatformTrack.track.artists,
    });
    expect(knownMbidMap.get("track-mbid-1")).toBe("track-1");
    expect(artistsToSave).toEqual(savedArtists);
    expect(knownArtistMap).toBeInstanceOf(Map);
    expect(userId).toBe("user-1");
  });

  it("advances the cursor using the first track's playedAt plus 1000ms", async () => {
    await lastfmPoller(connection);

    expect(redisSet).toHaveBeenCalledWith(
      "lastfm-cursor:user-1",
      track.playedAt + 1000,
      "EX",
      CURSOR_TTL,
    );
  });

  it("does not advance the cursor when there are no tracks", async () => {
    toLastfmTrack.mockReturnValue([]);

    await lastfmPoller(connection);

    expect(redisSet).not.toHaveBeenCalled();
  });

  it("does not advance cursor when dedupe enqueue fails", async () => {
    enqueueDedupe.mockRejectedValue(new Error("Dedupe enqueue failed"));

    await expect(lastfmPoller(connection)).rejects.toThrow(
      "Dedupe enqueue failed",
    );

    expect(redisSet).not.toHaveBeenCalled();
  });
});
