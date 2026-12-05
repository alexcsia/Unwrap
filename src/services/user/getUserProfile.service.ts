import { findUserById } from "@/models/user.model";
import { ApiError } from "@/errors/ApiError";

export const getUserProfile = async (userId: string) => {
  const user = await findUserById(userId);
  if (!user) throw new ApiError(404, "NOT_FOUND", "User not found");

  return { username: user.displayName, email: user.email };
};
