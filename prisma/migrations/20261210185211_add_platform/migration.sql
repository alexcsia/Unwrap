/*
  Warnings:

  - Added the required column `platform` to the `Upload` table without a default value. This is not possible if the table is not empty.

*/
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UploadStatus" ADD VALUE 'DONE';
ALTER TYPE "UploadStatus" ADD VALUE 'IMPORTING';
ALTER TYPE "UploadStatus" ADD VALUE 'FAILED';

-- AlterTable
ALTER TABLE "Upload" ADD COLUMN     "platform" TEXT NOT NULL;
