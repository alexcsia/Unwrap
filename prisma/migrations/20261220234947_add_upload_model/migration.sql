/*
  Warnings:

  - The values [QUEUED,DONE,IMPORTING,FAILED] on the enum `UploadStatus` will be removed. If these variants are still used in the database, this will fail.
  - You are about to drop the column `platform` on the `Upload` table. All the data in the column will be lost.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "UploadStatus_new" AS ENUM ('PENDING', 'QUEUEUD');
ALTER TABLE "Upload" ALTER COLUMN "status" TYPE "UploadStatus_new" USING ("status"::text::"UploadStatus_new");
ALTER TYPE "UploadStatus" RENAME TO "UploadStatus_old";
ALTER TYPE "UploadStatus_new" RENAME TO "UploadStatus";
DROP TYPE "UploadStatus_old";
COMMIT;

-- AlterTable
ALTER TABLE "Upload" DROP COLUMN "platform",
ALTER COLUMN "status" SET DEFAULT 'PENDING';
