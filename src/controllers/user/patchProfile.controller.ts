import type { Request, Response, NextFunction } from "express";
import { ApiError } from "@/errors/ApiError";
import { updateUserProfile } from "@/services/user/updateProfile.service";

export const patchUserProfileController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const userId = req.user?.id;
  const { username, email } = req.body;

  if (!userId) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "User session not found or expired",
    );
  }

  const user = await updateUserProfile(userId, username, email);

  res.status(200).json(user);
};
