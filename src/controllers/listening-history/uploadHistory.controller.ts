import type { Request, Response } from "express";
import { ApiError } from "@/errors/ApiError";
import { getPlatformAdapter } from "@/platforms/registry";
import { randomUUID } from "node:crypto";
import prisma from "@/utils/prisma.util";
import { historyQueue } from "@/lib/queue";
import { getStorage, getUploadBucket } from "@/lib/storage";

const MAX_BYTES = 500 * 1024 * 1024;

export const uploadHistoryController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const userId = req.user!.id;
  if (!userId) {
    throw new ApiError(401, "UNAUTHORIZED", "User ID missing from session");
  }
  const platform = req.platform;
  if (!platform) {
    throw new ApiError(404, "NOT_FOUND", "Platform requested was not found");
  }
  const uploadId = randomUUID();
  const objectName = `uploads/${userId}/${uploadId}.zip`;

  const adapter = getPlatformAdapter(platform);
  await prisma.upload.create({
    data: {
      id: uploadId,
      userId,
      platform: adapter.platformName,
      objectName,
      status: "PENDING",
    },
  });
  const bucket = getUploadBucket();

  const [url] = await bucket.file(objectName).getSignedUrl({
    version: "v4",
    action: "write",
    expires: Date.now() + 15 * 60 * 1000,
    contentType: "application/zip",
    extensionHeaders: { "x-goog-content-length-range": `0,${MAX_BYTES}` },
  });

  res.status(201).json({ uploadId, url });
};

export const completeUpload = async (req: Request, res: Response) => {
  const upload = await prisma.upload.findFirst({
    where: { id: req.params.id, userId: req.user!.id },
  });
  if (!upload) throw new ApiError(404, "NOT_FOUND", "Upload not found");
  if (upload.status !== "PENDING") {
    res.json({ status: upload.status });

    return;
  } // retry-safe

  const bucket = getUploadBucket();

  const [meta] = await bucket
    .file(upload.objectName)
    .getMetadata()
    .catch((err: any) => {
      console.log(err);
      throw new ApiError(400, "BAD_REQUEST", "File was not uploaded");
    });
  if (Number(meta.size) > MAX_BYTES)
    throw new ApiError(400, "BAD_REQUEST", "File too large");

  await historyQueue.add(
    "import-upload",
    { uploadId: upload.id },
    {
      jobId: `import-upload-${upload.id}`,
      removeOnComplete: { age: 24 * 3600 },
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
    },
  );

  await prisma.upload.update({
    where: { id: upload.id },
    data: { status: "QUEUED" },
  });

  res.json({ status: "QUEUED" });
};
