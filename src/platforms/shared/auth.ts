import { randomBytes } from "crypto";
import { redisCache } from "@/lib/redis";
import type { Platform } from "@/models/connectedPlatforms";

export const STATE_TTL_SECONDS = 10 * 60; // 10 min

const keyFor = (state: string): string => `oauth:state:${state}`;
type PlatformLike = Platform | { platformName: Platform };

export const createOAuthState = async (
  userId: string,
  platform: PlatformLike,
): Promise<string> => {
  const platformName =
    typeof platform === "string" ? platform : platform.platformName;

  if (typeof userId !== "string" || !userId) {
    throw new TypeError("createOAuthState expected a string userId");
  }

  const state = randomBytes(32).toString("hex");
  const payload = JSON.stringify({ userId, platform: platformName });

  await redisCache.set(keyFor(state), payload, "EX", STATE_TTL_SECONDS);

  return state;
};

export const consumeOAuthState = async (platform: string, state: string) => {
  const raw = await redisCache.getdel(`oauth:state:${state}`);
  if (!raw) return null;
  const data = JSON.parse(raw);
  return data.platform === platform ? (data.userId as string) : null;
};
