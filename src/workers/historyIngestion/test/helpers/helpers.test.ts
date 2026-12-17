import { beforeEach, describe, expect, test, mock } from "bun:test";

import { createFetchAndCacheSpotifyArtists } from "../../helpers";
import { CACHE_TTL_SEC } from "@/workers/shared/rateLimit";
import type { UploadData } from "../../../types";

const getSpotifyArtistIdsMock = mock();
const redisGetMock = mock();
const redisExpireMock = mock();
const redisSetMock = mock();

const fetchAndCacheSpotifyArtists = createFetchAndCacheSpotifyArtists({
  getSpotifyArtistIds: getSpotifyArtistIdsMock as any,
  cache: {
    get: redisGetMock as any,
    expire: redisExpireMock as any,
    set: redisSetMock as any,
  },
  cacheTtlSec: CACHE_TTL_SEC,
});

beforeEach(() => {
  getSpotifyArtistIdsMock.mockReset();
  redisGetMock.mockReset();
  redisExpireMock.mockReset();
  redisSetMock.mockReset();

  redisGetMock.mockResolvedValue(null);
  redisExpireMock.mockResolvedValue(1);
  redisSetMock.mockResolvedValue("OK");
});

describe("fetchAndCacheSpotifyArtists", () => {
  test("should fetch, cache, and return Spotify metadata", async () => {
    const metadata = [
      {
        trackId: "track-123",
        artists: [
          { platformId: "spotify-123", name: "Lady Gaga" },
          { platformId: "spotify-456", name: "Bruno Mars" },
        ],
        isrc: "USRC12345678",
      },
    ];

    getSpotifyArtistIdsMock.mockResolvedValue(metadata);

    const entries = [
      {
        platformTrackId: "track-123",
      } as UploadData,
    ];

    const result = await fetchAndCacheSpotifyArtists(entries);

    expect(result.get("track-123")).toEqual({
      artists: metadata[0]!.artists,
      isrc: "USRC12345678",
    });

    expect(getSpotifyArtistIdsMock).toHaveBeenCalledWith(["track-123"]);

    expect(redisSetMock).toHaveBeenCalledWith(
      "spotify:track:track-123:artists",
      JSON.stringify({
        artists: metadata[0]!.artists,
        isrc: "USRC12345678",
      }),
      "EX",
      CACHE_TTL_SEC,
    );
  });

  test("should return cached metadata without calling Spotify", async () => {
    const cachedMetadata = {
      artists: [{ platformId: "spotify-123", name: "Lady Gaga" }],
      isrc: "USRC12345678",
    };

    redisGetMock.mockResolvedValue(JSON.stringify(cachedMetadata));

    const entries = [
      {
        platformTrackId: "track-123",
      } as UploadData,
    ];

    const result = await fetchAndCacheSpotifyArtists(entries);

    expect(result.get("track-123")).toEqual(cachedMetadata);

    expect(redisExpireMock).toHaveBeenCalledWith(
      "spotify:track:track-123:artists",
      CACHE_TTL_SEC,
    );

    expect(getSpotifyArtistIdsMock).not.toHaveBeenCalled();
    expect(redisSetMock).not.toHaveBeenCalled();
  });

  test("should return an empty artist list when Spotify has no artists", async () => {
    getSpotifyArtistIdsMock.mockResolvedValue([
      {
        trackId: "track-123",
        artists: [],
        isrc: null,
      },
    ]);

    const entries = [
      {
        platformTrackId: "track-123",
      } as UploadData,
    ];

    const result = await fetchAndCacheSpotifyArtists(entries);

    expect(result.get("track-123")).toEqual({
      artists: [],
      isrc: null,
    });
  });

  test("should fetch each unique track only once", async () => {
    getSpotifyArtistIdsMock.mockResolvedValue([
      {
        trackId: "track-123",
        artists: [{ platformId: "spotify-123", name: "Lady Gaga" }],
        isrc: null,
      },
    ]);

    const entries = [
      { platformTrackId: "track-123" },
      { platformTrackId: "track-123" },
    ] as UploadData[];

    const result = await fetchAndCacheSpotifyArtists(entries);

    expect(result.size).toBe(1);
    expect(getSpotifyArtistIdsMock).toHaveBeenCalledTimes(1);
  });
});
