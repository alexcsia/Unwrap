import { beforeEach, describe, expect, mock, test } from "bun:test";
import { Queue } from "bullmq";
import { createSpotifyEntriesProcessor } from "../spotifyParser";

const mockedAddBulk = mock();

const mockedQueue = {
  addBulk: mockedAddBulk,
} as unknown as Queue;

const processSpotifyEntries = createSpotifyEntriesProcessor(mockedQueue);

const USER_ID = "test-user-id";

function createSpotifyEntry(overrides: Partial<Record<string, any>> = {}) {
  return {
    ts: "2026-01-01T12:00:00Z",
    master_metadata_track_name: "Test Track",
    master_metadata_album_artist_name: "Test Artist",
    master_metadata_album_album_name: "Test Album",
    ms_played: 200000,
    spotify_track_uri: "spotify:track:track-123",
    ...overrides,
  };
}

describe("processSpotifyEntries", () => {
  beforeEach(() => {
    mockedAddBulk.mockReset();
    mockedAddBulk.mockResolvedValue([]);
  });

  test("transforms Spotify entries into a batch ingestion job", async () => {
    const entry = createSpotifyEntry();

    await processSpotifyEntries([entry], USER_ID);

    expect(mockedAddBulk).toHaveBeenCalledTimes(1);

    const jobs = mockedAddBulk.mock.calls[0]![0];

    expect(jobs).toHaveLength(1);

    expect(jobs[0]).toMatchObject({
      name: "history-ingestion",
      data: {
        userId: USER_ID,
        platform: "spotify",
        entries: [
          {
            spotify_track_uri: "spotify:track:track-123",
            platformName: "spotify",
            master_metadata_track_name: "Test Track",
            master_metadata_album_album_name: "Test Album",
            master_metadata_album_artist_name: "Test Artist",
            ms_played: 200000,
            source: "spotify_upload",
            isrc: null,
            ts: "2026-01-01T12:00:00Z",
          },
        ],
      },
      opts: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 2000,
        },
        removeOnComplete: true,
        removeOnFail: {
          count: 1000,
        },
      },
    });

    expect(jobs[0].data.entries[0].uploadedAt).toBeString();
    expect(jobs[0].data.entries[0].metadata).toEqual(entry);
  });

  test("preserves the Spotify track URI in the batch entry", async () => {
    const trackId = "4iV5W9uYEdYUVa79Axb7Rh";

    await processSpotifyEntries(
      [
        createSpotifyEntry({
          spotify_track_uri: `spotify:track:${trackId}`,
        }),
      ],
      USER_ID,
    );

    const jobs = mockedAddBulk.mock.calls[0]![0];

    expect(jobs[0].data.entries[0].spotify_track_uri).toBe(
      `spotify:track:${trackId}`,
    );
  });

  test("creates batch jobs using the configured batch size", async () => {
    const entries = Array.from({ length: 21 }, (_, index) =>
      createSpotifyEntry({
        spotify_track_uri: `spotify:track:track${index}`,
        ts: new Date(1700000000000 + index * 1000).toISOString(),
        ms_played: 60000,
      }),
    );

    await processSpotifyEntries(entries, USER_ID, 10);

    expect(mockedAddBulk).toHaveBeenCalledTimes(3);

    const allJobs = mockedAddBulk.mock.calls.flatMap((call) => call[0]);

    expect(allJobs).toHaveLength(3);

    expect(allJobs.map((job: any) => job.data.entries.length)).toEqual([
      10, 10, 1,
    ]);

    const allEntries = allJobs.flatMap((job: any) => job.data.entries);

    expect(allEntries).toHaveLength(21);
  });

  test("skips entries without a Spotify track URI", async () => {
    await processSpotifyEntries(
      [createSpotifyEntry({ spotify_track_uri: null }), createSpotifyEntry()],
      USER_ID,
    );

    const jobs = mockedAddBulk.mock.calls[0]![0];

    expect(jobs).toHaveLength(1);
    expect(jobs[0].data.entries).toHaveLength(1);
  });

  test("does not enqueue jobs when all entries are invalid", async () => {
    await processSpotifyEntries(
      [
        createSpotifyEntry({ spotify_track_uri: null }),
        createSpotifyEntry({ spotify_track_uri: undefined }),
      ],
      USER_ID,
    );

    expect(mockedAddBulk).not.toHaveBeenCalled();
  });

  test("does not enqueue jobs when entries are empty", async () => {
    await processSpotifyEntries([], USER_ID);

    expect(mockedAddBulk).not.toHaveBeenCalled();
  });

  test("rejects when user ID is missing", async () => {
    await expect(
      processSpotifyEntries([createSpotifyEntry()], ""),
    ).rejects.toThrow("User ID is undefined");

    expect(mockedAddBulk).not.toHaveBeenCalled();
  });
});
