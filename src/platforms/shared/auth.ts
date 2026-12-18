import { randomBytes } from "crypto";
import { redisCache } from "@/lib/redis";
import { ApiError } from "@/errors/ApiError";

export const STATE_TTL_SECONDS = 10 * 60; // 10 min

const keyFor = (state: string): string => `oauth:state:${state}`;

export const createOAuthState = async (
  userId: string,
  platform: string,
): Promise<string> => {
  if (typeof userId !== "string" || typeof platform !== "string") {
    throw new ApiError(
      500,
      "DEFAULT",
      `Invalid OAuth state arguments: userId=${typeof userId}, platform=${typeof platform}`,
    );
  }

  const state = randomBytes(32).toString("hex");
  await redisCache.set(
    keyFor(state),
    JSON.stringify({ userId, platform }),
    "EX",
    STATE_TTL_SECONDS,
  );
  return state;
};

export const consumeOAuthState = async (platform: string, state: string) => {
  const raw = await redisCache.getdel(`oauth:state:${state}`);
  if (!raw) return null;
  const data = JSON.parse(raw);
  return data.platform === platform ? (data.userId as string) : null;
};
