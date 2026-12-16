import { Storage } from "@google-cloud/storage";

const gcloudProjectId = process.env.GCLOUD_PROJECT_ID;
if (!gcloudProjectId)
  throw new Error("Google Cloud ProjectId missing from env");

export const storage = new Storage({
  projectId: gcloudProjectId,
});

export const bucket = storage.bucket(process.env.UPLOAD_BUCKET!);
