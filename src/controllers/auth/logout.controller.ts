import type { Request, Response } from "express";
import { ApiError } from "@/errors/ApiError";
import { logoutUser } from "@/services/auth/logoutUser.service";

/**
 * POST /auth/logout
 *
 * Endpoint for logging out the user. Requires a valid access token.
 * Clears accessToken and refreshToken cookies.
 * Invalidates the refresh token on the server.
 * Returns an unauthorized error if no user is authenticated.
 */

export const logoutController = async (req: Request, res: Response) => {
  const userId = req.user?.id;

  if (!userId) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "User session not found or expired",
    );
  }

  await logoutUser(userId);

  const isProduction = process.env.NODE_ENV === "production";

  const cookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? ("none" as const) : ("lax" as const),
  };

  res.clearCookie(isProduction ? "__Secure-refresh" : "refresh", {
    ...cookieOptions,
    path: "/auth/refresh",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.clearCookie(isProduction ? "__Host-session" : "session", {
    ...cookieOptions,
    path: "/",
    maxAge: 15 * 60 * 1000,
  });
  res.status(200).json({ message: "Successfully logged out" });
};
