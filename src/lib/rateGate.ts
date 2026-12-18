import { redisCache } from "@/lib/redis";

const blockedKey = (p: string) => `gate:${p}:blocked-until`;
const windowKey = (p: string, sec: number) => `gate:${p}:win:${sec}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const createRateGate = (platform: string, maxPerSecond: number) => ({
  async blockedFor(): Promise<number> {
    const ttl = await redisCache.pttl(blockedKey(platform));
    return ttl > 0 ? ttl : 0;
  },

  async block(ms: number) {
    const current = await redisCache.pttl(blockedKey(platform));
    if (ms > current) await redisCache.set(blockedKey(platform), "1", "PX", ms);
  },

  async pace() {
    for (let i = 0; i < 5; i++) {
      const now = Date.now();
      const key = windowKey(platform, Math.floor(now / 1000));
      const n = await redisCache.incr(key);
      if (n === 1) await redisCache.expire(key, 2);
      if (n <= maxPerSecond) return;
      await sleep(1000 - (now % 1000));
    }
  },
});

export const spotifyGate = createRateGate("spotify", 2);
export const lastfmGate = createRateGate("lastfm", 4);
