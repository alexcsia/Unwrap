import { ApiError } from "@/errors/ApiError";
import { bcryptHash, comparePasswords, generateTokens } from "./helpers";
import { findUserByEmail } from "@/models/user.model";
import { saveRefreshToken } from "@/models/authSession.model";
import prisma from "@/utils/prisma.util";

/**
 * Service: authenticateUser
 *
 * Authenticates a user using email and password.
 *
 * Flow:
 * - Validates email input
 * - Fetches user by email
 * - Compares password with stored hash
 * - Generates access and refresh tokens
 * - Hashes refresh token and stores it in DB
 *
 * Returns:
 * - accessToken
 * - refreshToken (sessionId + raw token)
 *
 * Errors:
 * - 400 if email is missing
 * - 401 if user not found or password mismatch
 */

export const authenticateUser = async (
  email: string,
  password: string,
): Promise<{
  user: { email: string; username: string };
  accessToken: string;
  refreshToken: string;
}> => {
  if (!email) {
    throw new ApiError(400, "BAD_REQUEST", `User email undefined`);
  }

  const user = await findUserByEmail(email);
  if (!user)
    throw new ApiError(401, "UNAUTHENTICATED", `User email ${email} not found`);
  const passwordMatch = await comparePasswords(password, user.passwordHash);

  if (!passwordMatch)
    throw new ApiError(
      401,
      "UNAUTHENTICATED",
      "Password and email do not match",
    );

  const authTokens = await generateTokens(user.id);

  const hashedRefreshToken = await bcryptHash(authTokens.refreshToken);
  const session = await saveRefreshToken(prisma, user.id, hashedRefreshToken);

  return {
    user: { username: user.displayName, email: user.email },
    accessToken: authTokens.accessToken,
    refreshToken: `${session.id}.${authTokens.refreshToken}`,
  };
};
