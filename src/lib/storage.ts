import { Storage, type Bucket } from "@google-cloud/storage";

let storageInstance: Storage | undefined;

export const getStorage = (): Storage => {
  if (storageInstance) {
    return storageInstance;
  }

  const projectId = process.env.GCLOUD_PROJECT_ID;
  if (!projectId) {
    throw new Error("Google Cloud ProjectId missing from env");
  }

  storageInstance = new Storage({ projectId });
  return storageInstance;
};

export const getUploadBucket = (): Bucket => {
  const bucketName = process.env.UPLOAD_BUCKET;
  if (!bucketName) {
    throw new Error("GCS_BUCKET_NAME missing from env");
  }
  return getStorage().bucket(bucketName);
};
