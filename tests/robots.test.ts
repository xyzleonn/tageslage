import { describe, expect, it } from "vitest";
import { isPathAllowedByRobots, parseRobotsRules } from "../src/lib/pipeline/rss";

const allowed = (robots: string, path: string) =>
  isPathAllowedByRobots(parseRobotsRules(robots), path);

describe("robots.txt", () => {
  it("applies rules to every agent of a group, not only the last one", () => {
    const robots = "User-agent: *\nUser-agent: SomeBot\nDisallow: /privat/\n";
    expect(allowed(robots, "/privat/x")).toBe(false);
    expect(allowed(robots, "/news")).toBe(true);
  });

  it("prefers the group naming our bot over the wildcard group", () => {
    const robots = [
      "User-agent: *",
      "Disallow: /",
      "",
      "User-agent: tageslage-news-bot",
      "Disallow: /intern/",
    ].join("\n");
    expect(allowed(robots, "/feed.xml")).toBe(true);
    expect(allowed(robots, "/intern/a")).toBe(false);
  });

  it("lets the longest rule win and Allow win ties", () => {
    const robots = "User-agent: *\nDisallow: /news/\nAllow: /news/rss\n";
    expect(allowed(robots, "/news/rss.xml")).toBe(true);
    expect(allowed(robots, "/news/artikel")).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /a\nAllow: /a\n", "/a")).toBe(true);
  });

  it("supports * and $ patterns", () => {
    const robots = "User-agent: *\nDisallow: /*.pdf$\nDisallow: /*?session=\n";
    expect(allowed(robots, "/doc/file.pdf")).toBe(false);
    expect(allowed(robots, "/doc/file.pdf?x=1")).toBe(true);
    expect(allowed(robots, "/seite?session=1")).toBe(false);
  });

  it("allows everything for an empty Disallow, other bots, or no robots.txt", () => {
    expect(allowed("User-agent: *\nDisallow:\n", "/x")).toBe(true);
    expect(allowed("User-agent: OtherBot\nDisallow: /\n", "/x")).toBe(true);
    expect(allowed("", "/x")).toBe(true);
  });
});
