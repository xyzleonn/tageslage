import { describe, expect, it } from "vitest";
import { getBriefingStats, getLiveFeedStats } from "../src/lib/feed-stats";

describe("live feed statistics", () => {
  it("counts visible stories and deduplicates main and related publishers", () => {
    const visible = [
      {
        sourceName: "tagesschau",
        publishedAtMs: 200,
        publishedAtLabel: "12:00",
        relatedSources: [{ sourceName: "DLF" }, { sourceName: "Quelle" }],
      },
      {
        sourceName: " dlf ",
        publishedAtMs: 100,
        publishedAtLabel: "11:00",
        relatedSources: [{ sourceName: "Tagesschau" }, { sourceName: "" }],
      },
      {
        sourceName: "WDR",
        publishedAtMs: 300,
        publishedAtLabel: "Morgen, 09:00",
        isUpcoming: true,
      },
    ];

    expect(getLiveFeedStats(visible)).toEqual({
      itemCount: 3,
      sourceCount: 3,
      latestPublishedLabel: "12:00",
    });
    expect(getLiveFeedStats(visible.slice(1, 2))).toEqual({
      itemCount: 1,
      sourceCount: 2,
      latestPublishedLabel: "11:00",
    });
  });

  it("omits a last publication when the visible list is empty or only scheduled", () => {
    expect(getLiveFeedStats([])).toEqual({
      itemCount: 0,
      sourceCount: 0,
      latestPublishedLabel: null,
    });
    expect(
      getLiveFeedStats([
        {
          sourceName: "WDR",
          publishedAtMs: 300,
          publishedAtLabel: "Morgen, 09:00",
          isUpcoming: true,
        },
      ]).latestPublishedLabel,
    ).toBeNull();
  });
});

describe("briefing statistics", () => {
  it("counts read items and updates only within the supplied selection", () => {
    const visible = [
      { isRead: true, isUpdate: false },
      { isRead: false, isUpdate: true },
    ];
    expect(getBriefingStats(visible)).toEqual({
      totalCount: 2,
      readCount: 1,
      updateCount: 1,
      progressPct: 50,
    });
    expect(getBriefingStats(visible.slice(1))).toEqual({
      totalCount: 1,
      readCount: 0,
      updateCount: 1,
      progressPct: 0,
    });
  });

  it("has a valid zero progress for an empty selection", () => {
    expect(getBriefingStats([])).toEqual({
      totalCount: 0,
      readCount: 0,
      updateCount: 0,
      progressPct: 0,
    });
  });
});
