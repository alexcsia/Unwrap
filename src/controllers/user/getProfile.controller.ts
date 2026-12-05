import type { Request, Response, NextFunction } from "express";
import { ApiError } from "@/errors/ApiError";
import { getUserProfile } from "@/services/user/getUserProfile.service";

export const getUserProfileController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const userId = req.user?.id;

  if (!userId) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "User session not found or expired",
    );
  }

  const user = await getUserProfile(userId);

  res.status(200).json({ user: user });
};
