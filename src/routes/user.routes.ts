import express from "express";
import { createUserController } from "@/controllers/user/create.controller";
import { generalLimiter } from "@/middleware/rateLimit.middleware";
import { deleteUserController } from "@/controllers/user/delete.controller";
import { checkAuth } from "@/middleware/auth.middleware";
import { validateRequest } from "@/middleware/validateRequest.middleware";
import { createUserSchema, patchUserProfile } from "@/schemas/user.schema";
import { getUserProfileController } from "@/controllers/user/getProfile.controller";
import { patchUserProfileController } from "@/controllers/user/patchProfile.controller";

const router = express.Router();

router.use(generalLimiter);

router.post(
  "/register",
  validateRequest(createUserSchema, "body"),
  createUserController,
);
router.delete("/delete", generalLimiter, checkAuth, deleteUserController);
router.get(
  "/user/profile",
  generalLimiter,
  checkAuth,
  getUserProfileController,
);

router.patch(
  "/user/profile",
  generalLimiter,
  validateRequest(patchUserProfile, "body"),
  checkAuth,
  patchUserProfileController,
);

export default router;
