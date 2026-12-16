import { findUserById } from "@/models/user.model";
import { hashPassword } from "@/services/user/helpers";
import bcrypt from "bcrypt";
import { ApiError } from "@/errors/ApiError";
import { changeUserPassword } from "@/models/user.model";

export const changePasswordService = async (
  currentPassword: string,
  newPassword: string,
  userId: string,
) => {
  const user = await findUserById(userId);

  if (!user || !user.passwordHash) {
    throw new ApiError(401, "UNAUTHENTICATED", "Invalid current password");
  }

  const isPasswordValid = await bcrypt.compare(
    currentPassword,
    user.passwordHash,
  );

  if (!isPasswordValid) {
    throw new ApiError(401, "UNAUTHENTICATED", "Invalid current password");
  }

  const newHashedPassword = await hashPassword(newPassword);
  await changeUserPassword(newHashedPassword, userId);
};
