import crypto from "node:crypto";
import { XMLParser } from "fast-xml-parser";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { rawArticles, sources } from "@/db/schema";
import { assertSafeExternalUrl, hashUrl, normalizeUrl, safeFetchText } from "@/lib/security/ssrf";
import { sanitizePlainText } from "@/lib/utils";
import { extractMainTextFromHtml } from "./firecrawl";
import { pickFeedImage } from "./images";

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: true,
});

interface RobotsRule {
  allow: boolean;
  pattern: string;
}

const robotsCache = new Map<string, { rules: RobotsRule[]; fetchedAt: number }>();
const MAX_ROBOTS_CACHE = 200;
const ROBOTS_AGENT_TOKEN = "tageslage-news-bot";

/**
 * Parses robots.txt per RFC 9309: consecutive User-agent lines form one group,
 * the group naming our bot wins over "*", and rules of all matching groups merge.
 */
export function parseRobotsRules(text: string, agentToken = ROBOTS_AGENT_TOKEN): RobotsRule[] {
  const groups: Array<{ agents: string[]; rules: RobotsRule[] }> = [];
  let current: { agents: string[]; rules: RobotsRule[] } | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === "user-agent") {
      // A User-agent line after rules starts a new group.
      if (!current || current.rules.length > 0) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if ((key === "allow" || key === "disallow") && current) {
      // An empty Disallow allows everything, so it adds no rule.
      if (value) current.rules.push({ allow: key === "allow", pattern: value });
    }
  }

  const token = agentToken.toLowerCase();
  const own = groups.filter((g) => g.agents.includes(token));
  const chosen = own.length > 0 ? own : groups.filter((g) => g.agents.includes("*"));
  return chosen.flatMap((g) => g.rules);
}

function robotsPatternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regex = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${regex}${anchored ? "$" : ""}`).test(path);
}

/** The longest matching rule decides; on a tie, Allow wins. No match means allowed. */
export function isPathAllowedByRobots(rules: RobotsRule[], path: string): boolean {
  let best: RobotsRule | null = null;
  for (const rule of rules) {
    if (!robotsPatternMatches(rule.pattern, path)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow)
    ) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

export async function isAllowedByRobots(urlStr: string): Promise<boolean> {
  try {
    const url = new URL(urlStr);
    const origin = url.origin;
    const cached = robotsCache.get(origin);
    let rules: RobotsRule[] = [];

    if (cached && Date.now() - cached.fetchedAt < 3600_000) {
      rules = cached.rules;
    } else {
      const robotsUrl = `${origin}/robots.txt`;
      const res = await safeFetchText(robotsUrl, {
        headers: { "User-Agent": FEED_USER_AGENT },
        timeoutMs: 3500,
        maxBytes: 100_000,
        maxRedirects: 2,
      });
      if (res.ok && res.text) rules = parseRobotsRules(res.text);
      if (robotsCache.size >= MAX_ROBOTS_CACHE) {
        const firstKey = robotsCache.keys().next().value;
        if (firstKey) robotsCache.delete(firstKey);
      }
      robotsCache.set(origin, { rules, fetchedAt: Date.now() });
    }

    return isPathAllowedByRobots(rules, `${url.pathname || "/"}${url.search}`);
  } catch {
    return true;
  }
}

const MAX_FEED_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const FEED_CONCURRENCY = 4;
// ~4 subrequests per source (robots, feed, insert, update); 5 sources per 15-min
// tick keeps every cron invocation safely under the 50-subrequest Workers Free cap
// while rotating through all 15 sources every 45 minutes.
const MAX_SOURCES_PER_RUN = 5;
const FEED_USER_AGENT = "tageslage-news-bot/1.0 (+personal-reader)";

/**
 * Fetches a feed with manual redirect handling (each hop is SSRF-checked) and a hard
 * size cap, so a hostile or broken feed cannot exhaust memory.
 */
interface FeedFetchResult {
  notModified: boolean;
  text: string;
  etag: string | null;
  lastModified: string | null;
}

async function fetchFeedText(
  feedUrl: string,
  validators: { etag?: string | null; lastModified?: string | null } = {},
): Promise<FeedFetchResult> {
  const res = await safeFetchText(feedUrl, {
    headers: {
      "User-Agent": FEED_USER_AGENT,
      Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
      ...(validators.etag ? { "If-None-Match": validators.etag } : {}),
      ...(validators.lastModified
        ? { "If-Modified-Since": validators.lastModified }
        : {}),
    },
    timeoutMs: 8000,
    maxBytes: MAX_FEED_BYTES,
    maxRedirects: MAX_REDIRECTS,
  });

  if (res.notModified) {
    return {
      notModified: true,
      text: "",
      etag: res.etag ?? validators.etag ?? null,
      lastModified: res.lastModified ?? validators.lastModified ?? null,
    };
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  return {
    notModified: false,
    text: res.text,
    etag: res.etag,
    lastModified: res.lastModified,
  };
}

/** Exponential backoff for sources that keep failing (0 = fetch now). */
export function sourceBackoffMs(errorCount: number): number {
  if (errorCount < 3) return 0;
  return Math.min(24 * 3600_000, 15 * 60_000 * 2 ** (errorCount - 3));
}

/**
 * Picks the sources for one ingest run: least recently fetched first, skipping
 * sources still in their error backoff. Without the skip, sources in backoff stay
 * the "oldest" forever and take every slot, so healthy feeds stop being fetched.
 */
export function selectSourcesForRun<
  T extends { errorCount: number; lastFetchedAt: Date | null },
>(candidates: T[], now = Date.now(), limit = MAX_SOURCES_PER_RUN): T[] {
  return candidates
    .filter((src) => {
      const backoff = sourceBackoffMs(src.errorCount);
      return !(backoff > 0 && src.lastFetchedAt && now - src.lastFetchedAt.getTime() < backoff);
    })
    .sort((a, b) => (a.lastFetchedAt?.getTime() ?? 0) - (b.lastFetchedAt?.getTime() ?? 0))
    .slice(0, limit);
}

async function runPool<T>(items: T[], size: number, worker: (item: T) => Promise<void>) {
  let next = 0;
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

interface ParsedFeedItem {
  title: string;
  link: string;
  publishedAt: Date | null;
  summary: string;
  /** Longer article text from the feed itself (content:encoded, Atom content), or "". */
  fullText: string;
  author: string | null;
  imageUrl: string | null;
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function extractText(val: unknown): string {
  if (typeof val === "string") return val;
  if (typeof val === "number") return String(val);
  if (val && typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj["#text"] === "string") return obj["#text"];
    if (typeof obj["@_href"] === "string") return obj["@_href"];
  }
  return "";
}

const AD_OR_PAYWALL_TITLE_RE =
  /^(?:anzeige|werbung|heise-?angebot|deal|deals|sponsored|partnerangebot|advertorial)\s*[:|\-–—]|^(?:heise\+|golem\s*plus)\s*[|:\-–—]|^\(g\+\)\s*/i;

export function isSponsoredOrPaywallTitle(title: string): boolean {
  return AD_OR_PAYWALL_TITLE_RE.test(title.trim());
}

/** WordPress appends "The post … appeared first on …" to feed text. */
const FEED_FOOTER_RE =
  /\s*(?:The post .{1,300}? appeared first on .{1,120}?\.|Der Beitrag .{1,300}? erschien zuerst auf .{1,120}?\.)\s*$/i;

export function cleanFeedSummary(rawText: string, maxLength = 480): string {
  const cleaned = sanitizePlainText(rawText, maxLength * 2)
    .replace(/\(Dokument,\s*öffnet ein neues Fenster\)/gi, "")
    .replace(/\[\s*mehr\s*\]/gi, "")
    .replace(/\s+mehr\s+(?=[A-ZÄÖÜ])/g, " ")
    .replace(/([.!?…])\s+mehr\s*$/gi, "$1")
    .replace(/https?:\/\/\S+\.(?:mp4|webm|m3u8|jpg|jpeg|png|webp)\S*/gi, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(FEED_FOOTER_RE, "")
    .replace(/\s*\([^)]{1,45},\s*[^)]{1,45}\)\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length <= maxLength) return cleaned;
  const cut = cleaned.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 120 ? cut.slice(0, lastSpace) : cut).trim()} …`;
}

const MAX_FEED_FULLTEXT = 5000;
const SHORT_TEASER_CHARS = 160;

/**
 * Many feeds put a one-sentence teaser in <description> and the article body in
 * <content:encoded> (Atom: <summary> vs. <content>). Keep the body as context, so
 * detail pages and briefings are not limited to the teaser.
 */
function feedTextFields(teaserRaw: string, bodyRaw: string): { summary: string; fullText: string } {
  let summary = cleanFeedSummary(teaserRaw || bodyRaw, 480);
  const candidates = [bodyRaw, teaserRaw]
    .filter(Boolean)
    .map((html) => extractMainTextFromHtml(html, MAX_FEED_FULLTEXT));
  const longest = (candidates.sort((a, b) => b.length - a.length)[0] ?? "").replace(FEED_FOOTER_RE, "");
  const fullText = longest.length > summary.length + 200 ? longest : "";
  // A bare one-liner teaser says little; open with the body instead.
  if (fullText && summary.length < SHORT_TEASER_CHARS) {
    summary = cleanFeedSummary(fullText, 480);
  }
  return { summary, fullText };
}

export function parseFeedXml(xml: string): ParsedFeedItem[] {
  const parsed = xmlParser.parse(xml) as Record<string, unknown>;
  const items: ParsedFeedItem[] = [];

  // RSS 2.0
  const rss = parsed.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;
  if (channel?.item) {
    for (const raw of asArray(channel.item as Record<string, unknown>[])) {
      const title = sanitizePlainText(extractText(raw.title), 300);
      const link = extractText(raw.link).trim();
      if (!title || !link || isSponsoredOrPaywallTitle(title)) continue;
      const pubStr = extractText(raw.pubDate || raw["dc:date"]);
      const pubDate = pubStr ? new Date(pubStr) : null;
      const validDate =
        pubDate && !Number.isNaN(pubDate.getTime()) ? pubDate : null;
      // Concise <description> stays the teaser; <content:encoded> becomes context.
      const { summary, fullText } = feedTextFields(
        extractText(raw.description),
        extractText(raw["content:encoded"]),
      );
      const imageUrl = pickFeedImage(raw);

      items.push({
        title,
        link,
        publishedAt: validDate,
        summary,
        fullText,
        author: sanitizePlainText(extractText(raw["dc:creator"] || raw.author), 120) || null,
        imageUrl,
      });
    }
    return items;
  }

  // Atom
  const feed = parsed.feed as Record<string, unknown> | undefined;
  if (feed?.entry) {
    for (const raw of asArray(feed.entry as Record<string, unknown>[])) {
      const title = sanitizePlainText(extractText(raw.title), 300);
      const links = asArray(raw.link as Record<string, unknown>[]);
      const altLink =
        links.find((l) => l?.["@_rel"] === "alternate" || !l?.["@_rel"])?.[
          "@_href"
        ] || extractText(raw.link);
      const link = typeof altLink === "string" ? altLink.trim() : "";
      if (!title || !link || isSponsoredOrPaywallTitle(title)) continue;
      const pubStr = extractText(raw.updated || raw.published);
      const pubDate = pubStr ? new Date(pubStr) : null;
      const validDate =
        pubDate && !Number.isNaN(pubDate.getTime()) ? pubDate : null;
      const { summary, fullText } = feedTextFields(
        extractText(raw.summary),
        extractText(raw.content),
      );
      const imageUrl = pickFeedImage({ ...raw, link: links });

      items.push({
        title,
        link,
        publishedAt: validDate,
        summary,
        fullText,
        author: sanitizePlainText(
          extractText((raw.author as Record<string, unknown> | undefined)?.name),
          120,
        ) || null,
        imageUrl,
      });
    }
  }

  return items;
}

export async function ingestRssSources(limitPerSource = 12): Promise<{
  discovered: number;
  deduplicated: number;
  errors: number;
}> {
  const activeSources = await db
    .select()
    .from(sources)
    .where(eq(sources.active, true));

  let discovered = 0;
  let deduplicated = 0;
  let errors = 0;

  const hostChecks = new Map<string, Promise<boolean>>();
  const isSafeItemUrl = (link: string): Promise<boolean> => {
    let key: string;
    try {
      const parsed = new URL(link);
      key = `${parsed.protocol}//${parsed.host}`;
    } catch {
      return Promise.resolve(false);
    }
    let check = hostChecks.get(key);
    if (!check) {
      check = assertSafeExternalUrl(link).then(
        () => true,
        () => false,
      );
      hostChecks.set(key, check);
    }
    return check;
  };

  const processSource = async (src: (typeof activeSources)[number]) => {
    const sourceStart = Date.now();
    console.log(`[tageslage.rss] Quelle ${src.id} (${src.name}) gestartet`);
    try {
      if (src.respectRobots) {
        const allowed = await isAllowedByRobots(src.feedUrl);
        if (!allowed) {
          // Mark it as visited, or it stays the oldest source and blocks a slot every run.
          await db
            .update(sources)
            .set({ lastFetchedAt: new Date(), lastError: "Durch robots.txt gesperrt." })
            .where(eq(sources.id, src.id));
          return;
        }
      }

      const feed = await fetchFeedText(src.feedUrl, {
        etag: src.etag,
        lastModified: src.lastModified,
      });
      if (feed.notModified) {
        await db
          .update(sources)
          .set({ lastFetchedAt: new Date(), lastError: null, errorCount: 0 })
          .where(eq(sources.id, src.id));
        return;
      }
      const parsedItems = parseFeedXml(feed.text).slice(0, limitPerSource);

      // One multi-row insert per source: every DB query is an HTTP subrequest on
      // Workers (50 per invocation on the Free plan), so per-item inserts exhaust it.
      const rows: (typeof rawArticles.$inferInsert)[] = [];
      for (const item of parsedItems) {
        try {
          if (!(await isSafeItemUrl(item.link))) continue;
          const canonicalUrl = normalizeUrl(item.link);
          rows.push({
            sourceId: src.id,
            canonicalUrl,
            urlHash: hashUrl(canonicalUrl),
            title: item.title,
            author: item.author,
            publishedAt: item.publishedAt ?? new Date(),
            summarySnippet: item.summary,
            // "feed" text counts as extracted, so detail pages skip the page fetch.
            extractedContent: item.fullText || item.summary,
            imageUrl: item.imageUrl,
            language: src.language,
            contentHash: crypto
              .createHash("sha256")
              .update(`${item.title}\n${item.summary}`)
              .digest("hex"),
            extractionMethod: item.fullText ? "feed" : "rss",
          });
        } catch {
          // Skip invalid item URL
        }
      }
      if (rows.length > 0) {
        const inserted = await db
          .insert(rawArticles)
          .values(rows)
          .onConflictDoNothing({ target: rawArticles.canonicalUrl })
          .returning({ id: rawArticles.id });
        discovered += inserted.length;
        deduplicated += rows.length - inserted.length;
      }

      await db
        .update(sources)
        .set({
          lastFetchedAt: new Date(),
          lastError: null,
          errorCount: 0,
          etag: feed.etag,
          lastModified: feed.lastModified,
        })
        .where(eq(sources.id, src.id));
      console.log(
        `[tageslage.rss] Quelle ${src.id} fertig in ${Date.now() - sourceStart} ms (${parsedItems.length} Einträge)`,
      );
    } catch (err) {
      errors += 1;
      const msg = err instanceof Error ? err.message : "Feed-Fehler";
      console.error(`[tageslage.rss] Quelle ${src.id} Fehler: ${msg}`, err instanceof Error ? err.cause : "");
      await db
        .update(sources)
        .set({
          lastFetchedAt: new Date(),
          lastError: msg.slice(0, 200),
          errorCount: src.errorCount + 1,
        })
        .where(eq(sources.id, src.id));
    }
  };

  const queue = selectSourcesForRun(activeSources);
  await runPool(queue, FEED_CONCURRENCY, processSource);

  return { discovered, deduplicated, errors };
}
