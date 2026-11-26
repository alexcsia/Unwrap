import type { Request, Response } from "express";
import { ApiError } from "@/errors/ApiError";
import { rotateRefreshToken } from "@/services/auth/rotateRefreshToken.service";

/**
 * POST /auth/refresh
 *
 * Endpoint for rotating tokens using a refresh token. Expects a refreshToken cookie.
 * On success, issues new access and refresh tokens and updates both cookies.
 * If the refresh token is missing or invalid, clears cookies and returns an error.
 * Cookies use httpOnly and secure settings in production.
 */
export const refreshController = async (req: Request, res: Response) => {
  const isProduction = process.env.NODE_ENV === "production";

  const refreshCookieName = isProduction ? "__Secure-refresh" : "refresh";
  const sessionCookieName = isProduction ? "__Host-session" : "session";

  const cookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? ("none" as const) : ("lax" as const),
  };
  try {
    const reqRefreshToken = req.cookies?.[refreshCookieName];

    if (!reqRefreshToken) {
      throw new ApiError(401, "UNAUTHENTICATED", "No refresh token provided");
    }

    const { accessToken, refreshToken } =
      await rotateRefreshToken(reqRefreshToken);

    res.cookie(refreshCookieName, refreshToken, {
      ...cookieOptions,
      path: "/auth/refresh",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.cookie(sessionCookieName, accessToken, {
      ...cookieOptions,
      path: "/",
      maxAge: 15 * 60 * 1000,
    });

    res.status(200).json({
      message: "Tokens refreshed successfully",
    });
  } catch (error) {
    res.clearCookie(sessionCookieName, {
      path: "/",
      secure: isProduction,
      sameSite: isProduction ? "none" : "lax",
    });

    res.clearCookie(refreshCookieName, {
      path: "/auth/refresh",
      secure: isProduction,
      sameSite: isProduction ? "none" : "lax",
    });

    throw error;
  }
};
