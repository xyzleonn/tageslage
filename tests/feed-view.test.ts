import { describe, expect, it } from "vitest";
import {
  feedHref,
  feedViewForEdition,
  feedViewHref,
  parseFeedCategory,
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

  it("parses the kategorie param, defaulting to alle", () => {
    expect(parseFeedCategory("politik")).toBe("politik");
    expect(parseFeedCategory("tech-ki")).toBe("tech-ki");
    expect(parseFeedCategory(undefined)).toBe("alle");
    expect(parseFeedCategory("")).toBe("alle");
    expect(parseFeedCategory("x".repeat(200))).toBe("alle");
    expect(parseFeedCategory(["politik"])).toBe("alle");
  });

  it("keeps view and category independent in the URL", () => {
    expect(feedHref({ category: "politik" })).toBe("/?kategorie=politik");
    expect(feedHref({ category: "politik" }, "/", "?ansicht=morgen")).toBe(
      "/?ansicht=morgen&kategorie=politik",
    );
    expect(
      feedHref({ category: "alle" }, "/", "?ansicht=abend&kategorie=politik"),
    ).toBe("/?ansicht=abend");
    expect(feedHref({ view: "live" }, "/", "?ansicht=morgen&kategorie=sport")).toBe(
      "/?kategorie=sport",
    );
  });
});
