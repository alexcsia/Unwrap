import { ApiError } from "@/errors/ApiError";
import type { Response, Request } from "express";
import { changePasswordService } from "@/services/user/changePassword.service";

export const changePasswordController = async (req: Request, res: Response) => {
  const userId = req.user?.id;

  if (!userId) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "User session not found or expired",
    );
  }

  const { newPassword, currentPassword } = req.body;

  await changePasswordService(currentPassword, newPassword, userId);
  res.status(200).json({ message: "Successfully changed password" });
};
