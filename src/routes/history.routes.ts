import express from "express";
import path from "path";
import { uploadHistoryController } from "@/controllers/listening-history/uploadHistory.controller";
import { getHistoryController } from "@/controllers/listening-history/getHistory.controller";
import { validatePlatform } from "@/middleware/platform.middleware";
import { checkAuth } from "@/middleware/auth.middleware";
import { generalLimiter } from "@/middleware/rateLimit.middleware";
import { createIdempotencyMiddleware } from "@/middleware/idempotency/idempotency.middleware";
import { validateRequest } from "@/middleware/validateRequest.middleware";
import { searchEntitiesSchema } from "@/schemas";
import { searchEntityController } from "@/controllers/listening-history/searchEntity.controller";
import { completeUpload } from "@/controllers/listening-history/uploadHistory.controller";

const router = express.Router();

router.use(generalLimiter);

router.get("/recent", checkAuth, getHistoryController);

router.post(
  "/:platform/uploads",
  checkAuth,
  validatePlatform,
  createIdempotencyMiddleware(),
  uploadHistoryController,
);
router.post("/uploads/:id/complete", checkAuth, completeUpload);

router.get(
  "/search",
  checkAuth,
  validateRequest(searchEntitiesSchema, "query"),
  searchEntityController,
);

export default router;
