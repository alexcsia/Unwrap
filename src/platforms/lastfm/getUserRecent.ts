import type { lastfmResponse } from "./types";
import { lastfmFetch } from "@/workers/shared/lastfmFetch";

const LASTFM_API_KEY = process.env.LASTFM_API_KEY;
const LASTFM_USER_AGENT = process.env.LASTFM_USER_AGENT;
const LIMIT = 50;

if (!LASTFM_USER_AGENT) {
  throw new Error("Lastfm user agent missing from env");
}

export const getUserRecentTracks = async (
  username: string,
  cursor: string | null,
): Promise<lastfmResponse> => {
  const res = await lastfmFetch(
    fetch,
    `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${username}&limit=${LIMIT}&api_key=${LASTFM_API_KEY}&from=${cursor}&format=json`,

    {
      headers: {
        "User-Agent": LASTFM_USER_AGENT,
        Accept: "application/json",
      },
    },
  );
  const data = await res.json();
  return data;
};
