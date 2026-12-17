import { beforeEach, describe, expect, test, mock } from "bun:test";

import { toUploadData, toSpotifyDTOs } from "../../helpers";
import type { UploadData, UploadArtist } from "@/workers/types";

const USER_ID = "user-123";

const baseRawEntry = {
  spotify_track_uri: "spotify:track:track-abc",
  master_metadata_track_name: "Test Track",
  master_metadata_album_album_name: "Test Album",
  master_metadata_album_artist_name: "Test Artist",
  ms_played: 180000,
  ts: "2026-01-01T12:00:00Z",
  isrc: undefined,
  uploadedAt: undefined,
  metadata: undefined,
};

beforeEach(() => {
  // No mocks are currently needed by these mapper tests.
});

describe("toSpotifyDTOs", () => {
  test("should map UploadData and artists to Spotify DTOs", () => {
    const entry: UploadData = {
      userId: USER_ID,
      platformTrackId: "track-123",
      platformName: "spotify",
      trackName: "Poker Face",
      albumName: "The Fame",
      durationMs: 238000,
      source: "upload",
      isrc: "USUM70807646",
      metadata: { foo: "bar" },
      playedAt: new Date("2024-08-17T10:38:00.000Z"),
      uploadedAt: new Date("2024-08-17T10:40:00.000Z"),
      artists: [],
    };

    const resolvedArtists: UploadArtist[] = [
      {
        platformId: "spotify-123",
        name: "Lady Gaga",
      },
    ];

    const result = toSpotifyDTOs(entry, resolvedArtists);

    expect(result).toEqual({
      track: {
        platformTrackId: "track-123",
        trackName: "Poker Face",
        albumName: "The Fame",
        durationMs: 238000,
        metadata: { foo: "bar" },
        isrc: "USUM70807646",
      },
      listeningHistory: {
        playedAt: entry.playedAt,
        platformName: "spotify",
        source: "upload",
        uploadedAt: entry.uploadedAt,
      },
      artists: [
        {
          name: "Lady Gaga",
          genres: [],
          imageUrl: undefined,
          platformId: "spotify-123",
        },
      ],
    });
  });

  test("should return empty artists when no artists are resolved", () => {
    const entry: UploadData = {
      userId: USER_ID,
      platformTrackId: "track-123",
      trackName: "Poker Face",
      albumName: "The Fame",
      durationMs: 238000,
      metadata: {},
      isrc: undefined,
      playedAt: new Date(),
      platformName: "spotify",
      source: "upload",
      uploadedAt: new Date(),
      artists: [],
    };

    const result = toSpotifyDTOs(entry, []);

    expect(result.artists).toEqual([]);
  });
});

describe("toUploadData", () => {
  test("transforms valid raw entry with all fields", () => {
    const raw = {
      ...baseRawEntry,
      isrc: "US1234567890",
      uploadedAt: "2026-01-02T12:00:00Z",
      metadata: { key: "value" },
    };

    const result = toUploadData(USER_ID, raw as any);

    expect(result).toEqual({
      userId: USER_ID,
      platformTrackId: "track-abc",
      platformName: "spotify",
      trackName: "Test Track",
      albumName: "Test Album",
      durationMs: 180000,
      source: "upload",
      isrc: "US1234567890",
      metadata: { key: "value" },
      playedAt: new Date("2026-01-01T12:00:00Z"),
      uploadedAt: new Date("2026-01-02T12:00:00Z"),
      artists: [
        {
          name: "Test Artist",
          platformId: "pending:Test Artist",
        },
      ],
    });
  });

  test("defaults uploadedAt to current date when missing", () => {
    const before = Date.now();

    const result = toUploadData(USER_ID, baseRawEntry as any);

    const after = Date.now();

    expect(result.uploadedAt).toBeInstanceOf(Date);
    expect(result.uploadedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(result.uploadedAt.getTime()).toBeLessThanOrEqual(after);
  });

  test("defaults metadata to empty object and isrc to undefined when omitted", () => {
    const raw = {
      ...baseRawEntry,
      isrc: "",
      metadata: undefined,
    };

    const result = toUploadData(USER_ID, raw as any);

    expect(result.isrc).toBeUndefined();
    expect(result.metadata).toEqual({});
  });

  test("creates a pending platformId for the raw Spotify artist", () => {
    const raw = {
      ...baseRawEntry,
      master_metadata_album_artist_name: "Artist A",
    };

    const result = toUploadData(USER_ID, raw as any);

    expect(result.artists).toEqual([
      {
        name: "Artist A",
        platformId: "pending:Artist A",
      },
    ]);
  });

  test("uses the Spotify artist name in the pending platformId", () => {
    const raw = {
      ...baseRawEntry,
      master_metadata_album_artist_name: "Lady Gaga",
    };

    const result = toUploadData(USER_ID, raw as any);

    expect(result.artists[0]).toEqual({
      name: "Lady Gaga",
      platformId: "pending:Lady Gaga",
    });
  });
});
