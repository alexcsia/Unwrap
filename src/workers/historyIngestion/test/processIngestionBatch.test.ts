import { beforeEach, afterEach, describe, expect, test, mock } from "bun:test";
import { UnrecoverableError, type Job } from "bullmq";
import {
  createProcessIngestBatch,
  type IngestBatchDeps,
} from "../processIngestionBatch";
import { type IngestBatchJobData } from "@/workers/types";

let consoleErrorSpy: ReturnType<typeof mock>;

beforeEach(() => {
  consoleErrorSpy = mock();
  console.error = consoleErrorSpy;
});

afterEach(() => {
  mock.restore();
});

describe("processIngestBatch", () => {
  const ingestHistoryMock = mock();
  const getPlatformAdapterMock = mock();
  const toUploadDataMock = mock();
  const fetchAndCacheSpotifyArtistsMock = mock();

  const deps: IngestBatchDeps = {
    getPlatformAdapter: getPlatformAdapterMock,
    toUploadData: toUploadDataMock,
    fetchAndCacheSpotifyArtists: fetchAndCacheSpotifyArtistsMock,
  };

  const processIngestBatch = createProcessIngestBatch(deps);

  const entries = [
    { trackName: "Track 1", platformTrackId: "track-1" },
    { trackName: "Track 2", platformTrackId: "track-2" },
  ] as any;

  const uploadEntries = [
    { trackName: "Track 1", platformTrackId: "track-1", userId: "user-123" },
    { trackName: "Track 2", platformTrackId: "track-2", userId: "user-123" },
  ] as any;

  const createJob = (platform = "spotify"): Job<IngestBatchJobData> =>
    ({
      id: "job-123",
      data: {
        userId: "user-123",
        platform,
        entries,
      },
    }) as Job<IngestBatchJobData>;

  beforeEach(() => {
    ingestHistoryMock.mockReset();
    getPlatformAdapterMock.mockReset();
    toUploadDataMock.mockReset();
    fetchAndCacheSpotifyArtistsMock.mockReset();

    getPlatformAdapterMock.mockReturnValue({
      ingestHistory: ingestHistoryMock,
    });

    toUploadDataMock
      .mockReturnValueOnce(uploadEntries[0])
      .mockReturnValueOnce(uploadEntries[1]);

    fetchAndCacheSpotifyArtistsMock.mockResolvedValue(undefined);
    ingestHistoryMock.mockResolvedValue({ status: "success" });
  });

  test("throws UnrecoverableError when platform does not support history ingestion", async () => {
    getPlatformAdapterMock.mockReturnValue({
      ingestHistory: undefined,
    });

    await expect(processIngestBatch(createJob())).rejects.toBeInstanceOf(
      UnrecoverableError,
    );

    expect(ingestHistoryMock).not.toHaveBeenCalled();
    expect(fetchAndCacheSpotifyArtistsMock).not.toHaveBeenCalled();
  });

  test("gets the platform adapter", async () => {
    await processIngestBatch(createJob());

    expect(getPlatformAdapterMock).toHaveBeenCalledWith("spotify");
  });

  test("converts every entry using toUploadData", async () => {
    await processIngestBatch(createJob());

    expect(toUploadDataMock).toHaveBeenCalledTimes(2);
    expect(toUploadDataMock).toHaveBeenNthCalledWith(1, "user-123", entries[0]);
    expect(toUploadDataMock).toHaveBeenNthCalledWith(2, "user-123", entries[1]);
  });

  test("fetches Spotify metadata before ingesting history", async () => {
    const callOrder: string[] = [];

    fetchAndCacheSpotifyArtistsMock.mockImplementation(async () => {
      callOrder.push("metadata");
    });

    ingestHistoryMock.mockImplementation(async () => {
      callOrder.push("ingestion");
      return { status: "success" };
    });

    await processIngestBatch(createJob("spotify"));

    expect(fetchAndCacheSpotifyArtistsMock).toHaveBeenCalledTimes(1);
    expect(fetchAndCacheSpotifyArtistsMock).toHaveBeenCalledWith(uploadEntries);

    expect(ingestHistoryMock).toHaveBeenCalledWith("user-123", uploadEntries);

    expect(callOrder).toEqual(["metadata", "ingestion"]);
  });

  test("does not fetch Spotify metadata for non-Spotify platforms", async () => {
    await processIngestBatch(createJob("lastfm"));

    expect(fetchAndCacheSpotifyArtistsMock).not.toHaveBeenCalled();
    expect(ingestHistoryMock).toHaveBeenCalledWith("user-123", uploadEntries);
  });

  test("matches Spotify platform case-insensitively", async () => {
    await processIngestBatch(createJob("SPOTIFY"));

    expect(fetchAndCacheSpotifyArtistsMock).toHaveBeenCalledTimes(1);
  });

  test("throws when adapter returns retry status", async () => {
    ingestHistoryMock.mockResolvedValue({ status: "retry" });

    await expect(processIngestBatch(createJob())).rejects.toThrow("retry");
  });

  test("propagates errors from metadata fetching", async () => {
    const error = new Error("Spotify API failed");

    fetchAndCacheSpotifyArtistsMock.mockRejectedValue(error);

    await expect(processIngestBatch(createJob())).rejects.toThrow(
      "Spotify API failed",
    );

    expect(ingestHistoryMock).not.toHaveBeenCalled();
  });

  test("propagates errors from history ingestion", async () => {
    ingestHistoryMock.mockRejectedValue(new Error("Database error"));

    await expect(processIngestBatch(createJob())).rejects.toThrow(
      "Database error",
    );
  });

  test("does not fetch metadata when adapter does not support ingestion", async () => {
    getPlatformAdapterMock.mockReturnValue({
      ingestHistory: undefined,
    });

    await expect(processIngestBatch(createJob())).rejects.toThrow();

    expect(toUploadDataMock).not.toHaveBeenCalled();
    expect(fetchAndCacheSpotifyArtistsMock).not.toHaveBeenCalled();
  });
});
