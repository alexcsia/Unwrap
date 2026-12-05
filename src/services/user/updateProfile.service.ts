import { findUserById } from "@/models/user.model";
import { ApiError } from "@/errors/ApiError";
import { updateUser } from "@/models/user.model";

export const updateUserProfile = async (
  userId: string,
  username?: string,
  email?: string,
) => {
  const user = await findUserById(userId);
  if (!user) throw new ApiError(404, "NOT_FOUND", "User not found");

  const updated = await updateUser(userId, username, email);

  return { username: updated.displayName, email: updated.email };
};
