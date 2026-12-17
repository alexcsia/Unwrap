import AdmZip from "adm-zip";
import path from "node:path";
import os from "node:os";
import { UnrecoverableError, type Job } from "bullmq";
import prisma from "@/utils/prisma.util";
import { getUploadBucket } from "@/lib/storage";
import { historyQueue } from "@/lib/queue";
import type { Platform } from "@/models/connectedPlatforms/types";
import type { IngestEntry } from "../types";
import { rm, mkdir, readFile } from "node:fs/promises";

const MAX_UNCOMPRESSED = 1024 ** 3;
const MAX_FILES = 200;
const BATCH_SIZE = 100;

type UploadRecord = {
  id: string;
  userId: string;
  status: string;
  objectName: string;
  platform: string;
};

type UploadImportDeps = {
  findUpload: (id: string) => Promise<UploadRecord | null>;
  updateUpload: (id: string, status: string) => Promise<unknown>;
  downloadObject: (objectName: string, destination: string) => Promise<void>;
  deleteObject: (objectName: string) => Promise<void>;
  addIngestBatch: (
    name: string,
    data: {
      userId: string;
      platform: Platform;
      entries: IngestEntry[];
    },
    options: {
      jobId: string;
      removeOnComplete: { age: number };
    },
  ) => Promise<unknown>;
  makeDir: (dir: string) => Promise<unknown>;
  readFile: (file: string) => Promise<Buffer>;
  removeFile: (file: string) => Promise<unknown>;
};

const defaultDeps: UploadImportDeps = {
  findUpload: (id) => prisma.upload.findUnique({ where: { id } }) as any,
  updateUpload: (id, status) =>
    prisma.upload.update({
      where: { id },
      data: { status: status as any },
    }),
  downloadObject: async (objectName, destination) => {
    const bucket = getUploadBucket();
    await bucket.file(objectName).download({ destination });
  },
  deleteObject: async (objectName) => {
    const bucket = getUploadBucket();

    await bucket.file(objectName).delete({ ignoreNotFound: true });
  },
  addIngestBatch: (name, data, options) =>
    historyQueue.add(name, data, options),
  makeDir: (dir) => mkdir(dir, { recursive: true }),
  readFile,
  removeFile: (file) => rm(file, { force: true }),
};

export const createUploadImportProcessor = (
  deps: UploadImportDeps = defaultDeps,
) => {
  return async (job: Job<{ uploadId: string }>) => {
    const upload = await deps.findUpload(job.data.uploadId);

    if (!upload || upload.status === "DONE") return;

    const tmpDir = path.join(os.tmpdir(), "unwrap-uploads");
    const tmp = path.join(tmpDir, `${upload.id}.zip`);

    await deps.makeDir(tmpDir);

    try {
      await deps.downloadObject(upload.objectName, tmp);

      const zipBuffer = await deps.readFile(tmp);
      const zip = new AdmZip(zipBuffer);
      const allEntries = zip.getEntries();

      const files = allEntries.filter(
        (e) =>
          !e.isDirectory &&
          /Streaming_History_Audio.*\.json$/i.test(e.entryName),
      );

      const total = files.reduce((n, e) => n + e.header.size, 0);

      if (
        files.length === 0 ||
        files.length > MAX_FILES ||
        total > MAX_UNCOMPRESSED
      ) {
        await deps.updateUpload(upload.id, "FAILED");
        throw new UnrecoverableError("Invalid or oversized archive");
      }

      let fileIdx = 0;

      for (const entry of files) {
        const buffer = entry.getData();
        const entries: IngestEntry[] = JSON.parse(buffer.toString("utf8"));

        for (let i = 0; i < entries.length; i += BATCH_SIZE) {
          await deps.addIngestBatch(
            "ingest-batch",
            {
              userId: upload.userId,
              platform: upload.platform as Platform,
              entries: entries.slice(i, i + BATCH_SIZE),
            },
            {
              jobId: `import-${upload.id}-${fileIdx}-${i}`,
              removeOnComplete: { age: 24 * 3600 },
            },
          );
        }

        fileIdx++;
      }

      await deps.updateUpload(upload.id, "IMPORTING");
      await deps.deleteObject(upload.objectName);
    } catch (err) {
      if (err instanceof UnrecoverableError) {
        await deps.updateUpload(upload.id, "FAILED");
      }

      throw err;
    } finally {
      await deps.removeFile(tmp);
    }
  };
};

export const processUploadImport = createUploadImportProcessor();
