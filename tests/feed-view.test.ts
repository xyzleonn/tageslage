import { describe, expect, it } from "vitest";
import {
  feedViewForEdition,
  feedViewHref,
  parseFeedView,
} from "@/lib/feed-view";

describe("feed view URL state", () => {
  it("parses the ansicht param, defaulting to live", () => {
    expect(parseFeedView("morgen")).toBe("morning");
    expect(parseFeedView("abend")).toBe("evening");
    expect(parseFeedView("live")).toBe("live");
    expect(parseFeedView(undefined)).toBe("live");
    expect(parseFeedView(["morgen"])).toBe("live");
  });

  it("builds hrefs that round-trip and keep other params", () => {
    expect(feedViewHref("morning")).toBe("/?ansicht=morgen");
    expect(feedViewHref("evening")).toBe("/?ansicht=abend");
    expect(feedViewHref("live")).toBe("/");
    expect(feedViewHref("live", "/", "?ansicht=morgen&x=1")).toBe("/?x=1");
    expect(feedViewHref("evening", "/", "?x=1")).toBe("/?x=1&ansicht=abend");
  });

  it("maps briefing editions to views", () => {
    expect(feedViewForEdition("morning")).toBe("morning");
    expect(feedViewForEdition("evening")).toBe("evening");
    expect(feedViewForEdition(undefined)).toBe("live");
  });
});
