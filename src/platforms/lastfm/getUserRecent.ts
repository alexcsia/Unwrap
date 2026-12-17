import type { lastfmResponse } from "./types";
import { lastfmFetch } from "@/workers/shared/lastfmFetch";
const LIMIT = 50;

function getLastfmConfig() {
  const apiKey = process.env.LASTFM_API_KEY;
  const userAgent = process.env.LASTFM_USER_AGENT;

  if (!apiKey || !userAgent) {
    throw new Error("Last.fm API configuration is missing");
  }

  return { apiKey, userAgent };
}

export const getUserRecentTracks = async (
  username: string,
  cursor: string | null,
): Promise<lastfmResponse> => {
  const { apiKey, userAgent } = getLastfmConfig();
  const res = await lastfmFetch(
    fetch,
    `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${username}&limit=${LIMIT}&api_key=${apiKey}&from=${cursor}&format=json`,

    {
      headers: {
        "User-Agent": userAgent,
        Accept: "application/json",
      },
    },
  );
  const data = await res.json();
  return data;
};
