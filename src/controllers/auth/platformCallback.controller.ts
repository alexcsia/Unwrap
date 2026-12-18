import type { Request, Response } from "express";
import { ApiError } from "@/errors/ApiError";
import { getPlatformAdapter } from "@/platforms/registry";
import type { Platform } from "@/models/connectedPlatforms/types";
import { consumeOAuthState } from "@/platforms/shared/auth";

export const platformCallbackController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const FRONTEND = process.env.FRONTEND_URL ?? "http://localhost:5173";

  try {
    const platform = req.params.platform as Platform;
    const state = typeof req.query.state === "string" ? req.query.state : "";

    const userId = state ? await consumeOAuthState(platform, state) : null;
    if (!userId) {
      throw new ApiError(400, "BAD_REQUEST", "Invalid or expired OAuth state");
    }

    const adapter = getPlatformAdapter(platform);
    await adapter.handleCallback(userId, req.query);

    return res.redirect(
      `${FRONTEND}/platforms?connected=${adapter.platformName}`,
    );
  } catch (error: any) {
    console.error("Platform callback failed:", error);
    const code =
      error instanceof ApiError ? error.code.toLowerCase() : "oauth_failed";
    return res.redirect(
      `${FRONTEND}/platforms?error=${encodeURIComponent(code)}`,
    );
  }
};
