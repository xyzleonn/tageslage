import { eq } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { db, ensureDatabaseSchema } from "../src/db";
import { rawArticles, sources } from "../src/db/schema";
import { seedSourcesIfEmpty } from "../src/db/seed";
import { ingestRssSources } from "../src/lib/pipeline/rss";
import { safeFetchText } from "../src/lib/security/ssrf";

vi.mock("../src/lib/security/ssrf", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/lib/security/ssrf")>(),
  safeFetchText: vi.fn(),
  assertSafeExternalUrl: vi.fn(async () => undefined),
}));

const base = "https://www.bundestag.de";
const oldUrl = base + "/static/appdata/includes/rss/aktuelle_meldungen.rss";
const newUrl = base + "/static/appdata/includes/rss/aktuellethemen.rss";
const article = base + "/dokumente/textarchiv/2026/kw51-de-ip-adressspeicherung-1245328";
const title = "Einführung einer IP-Adressspeicherung beschlossen";
const fixture = `<rss version="2.0"><channel><title>Aktuelle Themen</title>
  <item><title>${title}</title><link>${article}</link><guid>${article}</guid>
  <pubDate>Fri, 18 Dec 2026 08:00:00 GMT</pubDate></item>
</channel></rss>`;

const source = { name: "Deutscher Bundestag", url: base, categorySlug: "politik-weltgeschehen" };
const fetchFeed = vi.mocked(safeFetchText);
const response = { finalUrl: newUrl, notModified: false, etag: null, lastModified: null };

beforeEach(async () => {
  await ensureDatabaseSchema();
  await db.delete(rawArticles);
  await db.delete(sources);
  fetchFeed.mockReset();
});

it("seeds the current official feed on a fresh install", async () => {
  await seedSourcesIfEmpty();
  const rows = await db.select().from(sources).where(eq(sources.name, source.name));
  expect(rows.map((row) => row.feedUrl)).toEqual([newUrl]);
});

it("moves the old source in place and ingests the vote only once", async () => {
  const [legacy] = await db.insert(sources).values({
    ...source, feedUrl: oldUrl, respectRobots: false, etag: '"old"',
    lastModified: "Fri, 11 Dec 2026 08:00:00 GMT", lastFetchedAt: new Date(),
    lastError: "HTTP 404", errorCount: 6,
  }).returning();
  const [prior] = await db.insert(rawArticles).values({
    sourceId: legacy.id, canonicalUrl: base + "/archiv", urlHash: "archive", title: "Archiv",
  }).returning();

  await seedSourcesIfEmpty();
  await seedSourcesIfEmpty();
  expect(await db.select().from(sources)).toEqual([{
    ...legacy, feedUrl: newUrl, etag: null, lastModified: null,
    lastFetchedAt: null, lastError: null, errorCount: 0,
  }]);
  expect(await db.select().from(rawArticles)).toEqual([prior]);

  fetchFeed.mockResolvedValue({ ...response, ok: true, status: 200, text: fixture });
  expect(await ingestRssSources(8)).toEqual({ discovered: 1, deduplicated: 0, errors: 0 });
  expect(await ingestRssSources(8)).toEqual({ discovered: 0, deduplicated: 1, errors: 0 });
  expect(fetchFeed.mock.calls.map(([url]) => url)).toEqual([newUrl, newUrl]);
  expect(fetchFeed.mock.calls[0][1]?.headers).not.toHaveProperty("If-None-Match");
  expect(fetchFeed.mock.calls[0][1]?.headers).not.toHaveProperty("If-Modified-Since");
  const matches = await db.select().from(rawArticles).where(eq(rawArticles.canonicalUrl, article));
  expect(matches).toEqual([expect.objectContaining({ title, sourceId: legacy.id })]);
});

it("leaves independently configured old and new rows intact when both exist", async () => {
  const rows = await db.insert(sources).values([
    { ...source, feedUrl: oldUrl },
    { ...source, feedUrl: newUrl, active: false, respectRobots: false },
  ]).returning();
  await seedSourcesIfEmpty();
  expect(await db.select().from(sources).orderBy(sources.id)).toEqual(rows);
});

it("records a 404 and does not ingest its HTML as an article", async () => {
  await db.insert(sources).values({ ...source, feedUrl: newUrl, respectRobots: false });
  fetchFeed.mockResolvedValue({
    ...response, ok: false, status: 404, text: "<html><title>Nicht gefunden</title></html>",
  });
  expect(await ingestRssSources(8)).toEqual({ discovered: 0, deduplicated: 0, errors: 1 });
  expect(await db.select().from(rawArticles)).toEqual([]);
  expect(await db.select().from(sources)).toEqual([
    expect.objectContaining({ lastError: "HTTP 404", errorCount: 1 }),
  ]);
});
