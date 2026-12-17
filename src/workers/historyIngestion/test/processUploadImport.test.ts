import { beforeEach, describe, expect, test, mock } from "bun:test";
import AdmZip from "adm-zip";
import { UnrecoverableError } from "bullmq";
import { createUploadImportProcessor } from "../processUploadImport";
import type { IngestEntry } from "../../types";

const findUpload = mock();
const updateUpload = mock();
const downloadObject = mock();
const deleteObject = mock();
const addIngestBatch = mock();
const makeDir = mock();
const readFile = mock();
const removeFile = mock();

const upload = {
  id: "upload-123",
  userId: "user-123",
  status: "UPLOADED",
  objectName: "uploads/user-123/history.zip",
  platform: "spotify",
};

const processor = createUploadImportProcessor({
  findUpload,
  updateUpload,
  downloadObject,
  deleteObject,
  addIngestBatch,
  makeDir,
  readFile,
  removeFile,
});

const createZip = (files: Record<string, unknown[]>): Buffer => {
  const zip = new AdmZip();

  for (const [filename, entries] of Object.entries(files)) {
    zip.addFile(filename, Buffer.from(JSON.stringify(entries)));
  }

  return zip.toBuffer();
};

const createEntries = (count: number): IngestEntry[] =>
  Array.from({ length: count }, (_, i) => ({
    spotify_track_uri: `spotify:track:track-${i}`,
    master_metadata_track_name: `Track ${i}`,
    master_metadata_album_album_name: "Album",
    master_metadata_album_artist_name: "Artist",
    ms_played: 180000,
    ts: "2026-12-01T12:00:00Z",
  })) as IngestEntry[];

const createJob = () =>
  ({
    data: { uploadId: upload.id },
  }) as any;

beforeEach(() => {
  findUpload.mockReset();
  updateUpload.mockReset();
  downloadObject.mockReset();
  deleteObject.mockReset();
  addIngestBatch.mockReset();
  makeDir.mockReset();
  readFile.mockReset();
  removeFile.mockReset();

  findUpload.mockResolvedValue({ ...upload });
  updateUpload.mockResolvedValue({});
  downloadObject.mockResolvedValue(undefined);
  deleteObject.mockResolvedValue(undefined);
  addIngestBatch.mockResolvedValue({});
  makeDir.mockResolvedValue(undefined);
  removeFile.mockResolvedValue(undefined);
});

describe("processUploadImport", () => {
  test("does nothing when upload does not exist", async () => {
    findUpload.mockResolvedValue(null);

    await processor(createJob());

    expect(downloadObject).not.toHaveBeenCalled();
    expect(updateUpload).not.toHaveBeenCalled();
  });

  test("does nothing when upload is already DONE", async () => {
    findUpload.mockResolvedValue({
      ...upload,
      status: "DONE",
    });

    await processor(createJob());

    expect(downloadObject).not.toHaveBeenCalled();
    expect(addIngestBatch).not.toHaveBeenCalled();
  });

  test("downloads ZIP, queues batches and marks upload IMPORTING", async () => {
    const entries = createEntries(150);

    readFile.mockResolvedValue(
      createZip({
        "Spotify Extended Streaming History/Streaming_History_Audio_2026.json":
          entries,
      }),
    );

    await processor(createJob());

    expect(downloadObject).toHaveBeenCalledWith(
      upload.objectName,
      expect.any(String),
    );

    expect(addIngestBatch).toHaveBeenCalledTimes(2);

    expect(addIngestBatch).toHaveBeenNthCalledWith(
      1,
      "ingest-batch",
      {
        userId: upload.userId,
        platform: "spotify",
        entries: entries.slice(0, 100),
      },
      {
        jobId: `import-${upload.id}-0-0`,
        removeOnComplete: { age: 86400 },
      },
    );

    expect(addIngestBatch).toHaveBeenNthCalledWith(
      2,
      "ingest-batch",
      {
        userId: upload.userId,
        platform: "spotify",
        entries: entries.slice(100, 150),
      },
      {
        jobId: `import-${upload.id}-0-100`,
        removeOnComplete: { age: 86400 },
      },
    );

    expect(updateUpload).toHaveBeenCalledWith(upload.id, "IMPORTING");

    expect(deleteObject).toHaveBeenCalledWith(upload.objectName);
    expect(removeFile).toHaveBeenCalledTimes(1);
  });

  test("ignores non-audio JSON files", async () => {
    readFile.mockResolvedValue(
      createZip({
        "Streaming_History_Video_2026.json": createEntries(10),
        "ReadMeFirst.json": createEntries(10),
      }),
    );

    await expect(processor(createJob())).rejects.toBeInstanceOf(
      UnrecoverableError,
    );

    expect(addIngestBatch).not.toHaveBeenCalled();
    expect(updateUpload).toHaveBeenCalledWith(upload.id, "FAILED");
    expect(removeFile).toHaveBeenCalledTimes(1);
  });

  test("rejects archives with no matching audio files", async () => {
    readFile.mockResolvedValue(
      createZip({
        "ReadMeFirst.json": createEntries(10),
      }),
    );

    await expect(processor(createJob())).rejects.toThrow(
      "Invalid or oversized archive",
    );

    expect(updateUpload).toHaveBeenCalledWith(upload.id, "FAILED");
    expect(deleteObject).not.toHaveBeenCalled();
  });

  test("does not mark upload FAILED for ordinary errors", async () => {
    downloadObject.mockRejectedValue(new Error("GCS unavailable"));

    await expect(processor(createJob())).rejects.toThrow("GCS unavailable");

    expect(updateUpload).not.toHaveBeenCalled();
    expect(removeFile).toHaveBeenCalledTimes(1);
  });

  test("does not delete GCS object if queueing fails", async () => {
    readFile.mockResolvedValue(
      createZip({
        "Streaming_History_Audio_2026.json": createEntries(10),
      }),
    );

    addIngestBatch.mockRejectedValue(new Error("Redis unavailable"));

    await expect(processor(createJob())).rejects.toThrow("Redis unavailable");

    expect(updateUpload).not.toHaveBeenCalled();
    expect(deleteObject).not.toHaveBeenCalled();
    expect(removeFile).toHaveBeenCalledTimes(1);
  });

  test("marks upload FAILED when archive is invalid", async () => {
    readFile.mockResolvedValue(Buffer.from("not a ZIP file"));

    await expect(processor(createJob())).rejects.toThrow();

    expect(updateUpload).not.toHaveBeenCalled();
  });
});
