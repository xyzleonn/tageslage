import { describe, expect, it } from "vitest";
import { selectSourcesForRun } from "../src/lib/pipeline/rss";

const now = Date.parse("2026-12-21T12:00:00Z");
const ago = (min: number) => new Date(now - min * 60_000);

describe("selectSourcesForRun", () => {
  it("skips sources in backoff so they cannot take every slot", () => {
    const failing = Array.from({ length: 5 }, (_, i) => ({
      id: i,
      errorCount: 8, // backoff of many hours
      lastFetchedAt: ago(60),
    }));
    const healthy = [
      { id: 10, errorCount: 0, lastFetchedAt: ago(30) },
      { id: 11, errorCount: 0, lastFetchedAt: ago(20) },
    ];
    const picked = selectSourcesForRun([...failing, ...healthy], now);
    expect(picked.map((s) => s.id)).toEqual([10, 11]);
  });

  it("retries a failing source once its backoff has passed, oldest first", () => {
    const picked = selectSourcesForRun(
      [
        { id: 1, errorCount: 0, lastFetchedAt: ago(10) },
        { id: 2, errorCount: 3, lastFetchedAt: ago(20) }, // 15 min backoff, passed
        { id: 3, errorCount: 0, lastFetchedAt: null },
      ],
      now,
      2,
    );
    expect(picked.map((s) => s.id)).toEqual([3, 2]);
  });
});
