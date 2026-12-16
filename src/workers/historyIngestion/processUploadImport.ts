import AdmZip from "adm-zip";
import path from "node:path";
import os from "node:os";
import { UnrecoverableError, type Job } from "bullmq";
import prisma from "@/utils/prisma.util";
import { bucket } from "@/lib/storage";
import { historyQueue } from "@/lib/queue";
import type { Platform } from "@/models/connectedPlatforms/types";
import type { IngestEntry } from "../types";
import { rm, mkdir, stat, readFile } from "node:fs/promises";

const MAX_UNCOMPRESSED = 1024 ** 3; // 1 GB total
const MAX_FILES = 200;
const BATCH_SIZE = 100;

export const processUploadImport = async (job: Job<{ uploadId: string }>) => {
  const upload = await prisma.upload.findUnique({
    where: { id: job.data.uploadId },
  });
  if (!upload || upload.status === "DONE") return;

  const tmpDir = path.join(os.tmpdir(), "unwrap-uploads");
  const tmp = path.join(tmpDir, `${upload.id}.zip`);

  await mkdir(tmpDir, { recursive: true });
  try {
    await bucket.file(upload.objectName).download({ destination: tmp });

    const zipBuffer = await readFile(tmp);

    const zip = new AdmZip(zipBuffer);
    const allEntries = zip.getEntries();

    console.log("[history] ZIP opened:", {
      entries: allEntries.length,
      files: allEntries.map((e) => ({
        name: e.entryName,
        isDirectory: e.isDirectory,
        size: e.header.size,
      })),
    });

    const files = allEntries.filter(
      (e) =>
        !e.isDirectory && /Streaming_History_Audio.*\.json$/i.test(e.entryName),
    );

    // zip-bomb guard
    const total = files.reduce((n, e) => n + e.header.size, 0);
    if (
      files.length === 0 ||
      files.length > MAX_FILES ||
      total > MAX_UNCOMPRESSED
    ) {
      throw new UnrecoverableError("Invalid or oversized archive");
    }

    let fileIdx = 0;
    for (const entry of files) {
      console.log("[history] Reading JSON:", entry.entryName);

      const buffer = entry.getData();

      console.log("[history] JSON read:", {
        file: entry.entryName,
        bytes: buffer.length,
      });

      const entries: IngestEntry[] = JSON.parse(buffer.toString("utf8"));

      for (let i = 0; i < entries.length; i += BATCH_SIZE) {
        await historyQueue.add(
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

    await prisma.upload.update({
      where: { id: upload.id },
      data: { status: "IMPORTING" },
    });
    await bucket.file(upload.objectName).delete({ ignoreNotFound: true });
  } catch (err) {
    if (err instanceof UnrecoverableError) {
      await prisma.upload.update({
        where: { id: upload.id },
        data: { status: "FAILED" },
      });
    }
    throw err;
  } finally {
    await rm(tmp, { force: true });
  }
};
