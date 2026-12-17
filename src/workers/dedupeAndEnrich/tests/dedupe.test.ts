import { describe, test, expect, mock } from "bun:test";
import { dedupeTrackListens } from "../dedupe";

const USER_ID = "user-1";
const TRACK_ID = "track-1";

type Row = {
  id: string;
  platformName: "spotify" | "lastfm";
  playedAt: Date;
};

const makeDb = (rows: Row[]) => {
  const deletedIds: string[] = [];

  const findMany = mock(async () => rows);

  const deleteMany = mock(async (args: { where: { id: { in: string[] } } }) => {
    deletedIds.push(...args.where.id.in);
    return { count: args.where.id.in.length };
  });

  const db = {
    listeningHistory: { findMany, deleteMany },
  } as any;

  return { db, deletedIds };
};

describe("dedupeTrackListens", () => {
  test("deletes the Last.fm copy when both platforms report the same play at nearly the same time", async () => {
    const rows: Row[] = [
      {
        id: "spotify-row",
        platformName: "spotify",
        playedAt: new Date("2026-11-14T22:34:33.378Z"),
      },
      {
        id: "lastfm-row",
        platformName: "lastfm",
        playedAt: new Date("2026-11-14T22:34:34.000Z"),
      },
    ];

    const { db, deletedIds } = makeDb(rows);

    const removed = await dedupeTrackListens(db, USER_ID, TRACK_ID, 180_000);

    expect(removed).toBe(1);
    expect(deletedIds).toEqual(["lastfm-row"]);
  });

  test("no-ops when only one platform has the play", async () => {
    const rows: Row[] = [
      {
        id: "spotify-row",
        platformName: "spotify",
        playedAt: new Date("2026-01-01T12:00:00Z"),
      },
    ];

    const { db, deletedIds } = makeDb(rows);

    const removed = await dedupeTrackListens(db, USER_ID, TRACK_ID, 180_000);

    expect(removed).toBe(0);
    expect(deletedIds).toEqual([]);
  });

  test("keeps both rows when the gap exceeds the original matching threshold", async () => {
    const rows: Row[] = [
      {
        id: "spotify-row",
        platformName: "spotify",
        playedAt: new Date("2026-01-01T12:00:00Z"),
      },
      {
        id: "lastfm-row",
        platformName: "lastfm",
        playedAt: new Date("2026-01-01T12:09:00Z"),
      },
    ];

    const { db, deletedIds } = makeDb(rows);

    const removed = await dedupeTrackListens(db, USER_ID, TRACK_ID, 180_000);

    expect(removed).toBe(0);
    expect(deletedIds).toEqual([]);
  });

  test("each Spotify play claims at most one Last.fm row (repeated plays are preserved)", async () => {
    const rows: Row[] = [
      // Two genuine plays of the same song, 10 minutes apart.
      {
        id: "s1",
        platformName: "spotify",
        playedAt: new Date("2026-01-01T12:00:00Z"),
      },
      {
        id: "s2",
        platformName: "spotify",
        playedAt: new Date("2026-01-01T12:10:00Z"),
      },
      {
        id: "l1",
        platformName: "lastfm",
        playedAt: new Date("2026-01-01T12:00:02Z"),
      },
      {
        id: "l2",
        platformName: "lastfm",
        playedAt: new Date("2026-01-01T12:10:02Z"),
      },
    ];

    const { db, deletedIds } = makeDb(rows);

    const removed = await dedupeTrackListens(db, USER_ID, TRACK_ID, 180_000);

    expect(removed).toBe(2);
    expect(deletedIds.sort()).toEqual(["l1", "l2"]);
  });

  test("one Spotify play cannot collapse two distinct Last.fm plays", async () => {
    const rows: Row[] = [
      {
        id: "s1",
        platformName: "spotify",
        playedAt: new Date("2026-01-01T12:00:00Z"),
      },
      {
        id: "l1",
        platformName: "lastfm",
        playedAt: new Date("2026-01-01T12:00:02Z"),
      },
      {
        id: "l2",
        platformName: "lastfm",
        playedAt: new Date("2026-01-01T12:00:04Z"),
      },
    ];

    const { db, deletedIds } = makeDb(rows);

    const removed = await dedupeTrackListens(db, USER_ID, TRACK_ID, 180_000);

    expect(removed).toBe(1);
    expect(deletedIds).toHaveLength(1);
  });
});
