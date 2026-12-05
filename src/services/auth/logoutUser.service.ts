import { ApiError } from "@/errors/ApiError";
import { deleteRefreshToken } from "@/models/authSession.model";
import { findUserById } from "@/models/user.model";
import prisma from "@/utils/prisma.util";

/**
 * Service: logoutUser
 *
 * Logs out a user by invalidating stored refresh tokens.
 *
 * Flow:
 * - Deletes refresh token session from database
 *
 * Effect:
 * - Prevents further token refresh for the user
 */

export const logoutUser = async (userId: string) => {
  const user = await findUserById(userId);
  if (!user) throw new ApiError(404, "NOT_FOUND", "User was not found");
  await deleteRefreshToken(prisma, userId);
};
