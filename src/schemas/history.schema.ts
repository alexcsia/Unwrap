import { z } from "zod";

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const SUPPORTED_PLATFORMS = ["spotify"] as const;

export const uploadHistorySchema = z.object({
  fileName: z
    .string()
    .min(1, "File name is required")
    .regex(/\.zip$/i, "File must be a ZIP archive"),

  contentType: z.literal("application/zip"),

  size: z
    .number()
    .int()
    .min(1, "File is empty")
    .max(MAX_FILE_SIZE, "File too large"),
});

export const getHistorySchema = z.object({
  platform: z.enum(SUPPORTED_PLATFORMS),
});

export const searchEntitiesSchema = z.object({
  type: z.enum(["artist", "track"]),
  name: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  cursor: z
    .string()
    .nullable()
    .optional()
    .transform((val) => val || undefined),
});

export type UploadHistoryInput = z.infer<typeof uploadHistorySchema>;
