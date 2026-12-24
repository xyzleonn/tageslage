import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// next/headers only works inside a request, so the cookie jar is replaced by a Map.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const call = (path: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

let ownerId: number;

beforeAll(async () => {
  const { ensureBootstrapOwner } = await import("../src/db/seed");
  ownerId = await ensureBootstrapOwner();
});

beforeEach(() => jar.clear());

async function newTokenUser(ip: string) {
  const { POST } = await import("../src/app/api/auth/token/route");
  const res = await POST(call("/api/auth/token", "POST", { name: "Test" }, { "cf-connecting-ip": ip }));
  expect(res.status).toBe(201);
  return (await res.json()) as { token: string; user: { id: number; role: string } };
}

describe("token auth flow", () => {
  it("applies locally picked topics when the account is created", async () => {
    const { POST } = await import("../src/app/api/auth/token/route");
    const res = await POST(
      call(
        "/api/auth/token",
        "POST",
        {
          selectedTopics: [
            { slug: "gaming", name: "Gaming", priority: 8 },
            { slug: "eigenes-thema", name: "Eigenes Thema", priority: 5 },
          ],
        },
        { "cf-connecting-ip": "10.0.0.51" },
      ),
    );
    expect(res.status).toBe(201);
    const { user } = (await res.json()) as { user: { id: number } };

    const { db } = await import("../src/db");
    const { interests } = await import("../src/db/schema");
    const { eq } = await import("drizzle-orm");
    const rows = await db.select().from(interests).where(eq(interests.userId, user.id));
    const enabled = rows.filter((r) => r.enabled).map((r) => r.slug).sort();
    expect(enabled).toEqual(["eigenes-thema", "gaming"]);
    expect(rows.length).toBeGreaterThan(2);
  });

  it("creates an account, logs in with the token and rejects bad tokens", async () => {
    const { token, user } = await newTokenUser("10.0.0.1");
    expect(token).toMatch(/^tl_[a-f0-9]{4}(-[a-f0-9]{4}){7}$/);
    expect(user.role).toBe("member");

    jar.clear();
    const { POST: login } = await import("../src/app/api/auth/token/login/route");
    const ok = await login(call("/api/auth/token/login", "POST", { token }, { "cf-connecting-ip": "10.0.0.2" }));
    expect(ok.status).toBe(200);
    expect(jar.get("brief_session")).toBeTruthy();

    const unknown = await login(
      call("/api/auth/token/login", "POST", { token: "tl_0000-0000-0000-0000" }, { "cf-connecting-ip": "10.0.0.2" }),
    );
    expect(unknown.status).toBe(401);
    const malformed = await login(
      call("/api/auth/token/login", "POST", { token: "not-a-token-at-all" }, { "cf-connecting-ip": "10.0.0.2" }),
    );
    expect(malformed.status).toBe(400);
  });
});

describe("visitor isolation", () => {
  it("rejects every write and private read without a session", async () => {
    const { PATCH } = await import("../src/app/api/settings/route");
    const { GET: exportData } = await import("../src/app/api/user/export/route");
    const { DELETE: del } = await import("../src/app/api/user/account/route");
    const { POST: bookmark } = await import("../src/app/api/articles/[id]/bookmark/route");
    const { POST: check } = await import("../src/app/api/monitoring/[id]/check/route");

    expect((await PATCH(call("/api/settings", "PATCH", { theme: "dark" }))).status).toBe(401);
    expect((await exportData(call("/api/user/export", "GET"))).status).toBe(401);
    expect((await del(call("/api/user/account", "DELETE"))).status).toBe(401);
    const ctx = { params: Promise.resolve({ id: "1" }) };
    expect((await bookmark(call("/api/articles/1/bookmark", "POST"), ctx)).status).toBe(401);
    expect((await check(call("/api/monitoring/1/check", "POST"), ctx)).status).toBe(401);
  });
});

describe("shared source permissions", () => {
  const feed = { name: "Test", feedUrl: "https://93.184.216.34/feed.xml", categorySlug: "politik-weltgeschehen" };

  it("forbids members from changing the shared sources table", async () => {
    await newTokenUser("10.0.0.3");
    const { PATCH } = await import("../src/app/api/settings/route");
    expect((await PATCH(call("/api/settings", "PATCH", { newSource: feed }))).status).toBe(403);
    expect((await PATCH(call("/api/settings", "PATCH", { toggleSourceId: 1 }))).status).toBe(403);
  });

  it("lets the owner add sources but rejects private feed URLs", async () => {
    const { createUserSession } = await import("../src/lib/auth/session");
    await createUserSession(ownerId);
    const { PATCH } = await import("../src/app/api/settings/route");
    expect((await PATCH(call("/api/settings", "PATCH", { newSource: feed }))).status).toBe(200);
    const blocked = await PATCH(
      call("/api/settings", "PATCH", { newSource: { ...feed, feedUrl: "http://169.254.169.254/latest" } }),
    );
    expect(blocked.status).toBe(400);
  });
});

describe("account deletion", () => {
  it("removes the user and invalidates the session", async () => {
    const { user } = await newTokenUser("10.0.0.4");
    const { DELETE } = await import("../src/app/api/user/account/route");
    const res = await DELETE(call("/api/user/account", "DELETE"));
    expect(res.status).toBe(200);

    const { db } = await import("../src/db");
    const { users } = await import("../src/db/schema");
    const { eq } = await import("drizzle-orm");
    expect(await db.select().from(users).where(eq(users.id, user.id))).toHaveLength(0);
    const { getSessionUser } = await import("../src/lib/auth/session");
    expect(await getSessionUser()).toBeNull();
  });

  it("blocks deleting the bootstrap owner account", async () => {
    const { createUserSession } = await import("../src/lib/auth/session");
    await createUserSession(ownerId);
    const { DELETE } = await import("../src/app/api/user/account/route");
    const res = await DELETE(call("/api/user/account", "DELETE"));
    expect(res.status).toBe(403);
  });

  it("prevents cross-user bookmark IDOR and strips encryptedApiKeys from export", async () => {
    const { db } = await import("../src/db");
    const { generatedArticles } = await import("../src/db/schema");
    const { eq } = await import("drizzle-orm");
    const [ownerArticle] = await db
      .select({ id: generatedArticles.id })
      .from(generatedArticles)
      .where(eq(generatedArticles.userId, ownerId))
      .limit(1);

    await newTokenUser("10.0.0.9");
    if (ownerArticle) {
      const { POST: bookmark } = await import("../src/app/api/articles/[id]/bookmark/route");
      const idorRes = await bookmark(
        call(`/api/articles/${ownerArticle.id}/bookmark`, "POST"),
        { params: Promise.resolve({ id: String(ownerArticle.id) }) },
      );
      expect(idorRes.status).toBe(404);
    }

    const { GET: exportData } = await import("../src/app/api/user/export/route");
    const expRes = await exportData(call("/api/user/export", "GET"));
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get("cache-control")).toBe("no-store");
    const expJson = (await expRes.json()) as { preferences?: Record<string, unknown> };
    expect(expJson.preferences).toBeTruthy();
    expect("encryptedApiKeys" in (expJson.preferences ?? {})).toBe(false);
  });
});

describe("cron endpoint", () => {
  it("fails closed without a secret and rejects wrong secrets", async () => {
    const { POST } = await import("../src/app/api/cron/tick/route");
    delete process.env.CRON_SECRET;
    expect((await POST(call("/api/cron/tick", "POST"))).status).toBe(503);
    process.env.CRON_SECRET = "right-secret";
    expect((await POST(call("/api/cron/tick", "POST", undefined, { authorization: "Bearer wrong" }))).status).toBe(401);
    expect((await POST(call("/api/cron/tick", "POST"))).status).toBe(401);
    delete process.env.CRON_SECRET;
  });
});

describe("persistent rate limit", () => {
  it("counts in the database and blocks after the limit", async () => {
    const { checkRateLimitPersistent } = await import("../src/lib/security/rate-limit");
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await checkRateLimitPersistent("test:bucket", 3, 60_000));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
  });
});

describe("scheduler", () => {
  it("only enqueues LLM jobs for owner and recently active users, and one global RSS job", async () => {
    const { db } = await import("../src/db");
    const { users, scheduledJobs } = await import("../src/db/schema");
    const { eq } = await import("drizzle-orm");
    const old = new Date(Date.now() - 30 * 24 * 3600_000);
    const [stale] = await db
      .insert(users)
      .values({ name: "Inaktiv", role: "member", passwordHash: "", lastSeenAt: old })
      .returning({ id: users.id });
    const [fresh] = await db
      .insert(users)
      .values({ name: "Aktiv", role: "member", passwordHash: "" })
      .returning({ id: users.id });

    const { enqueueDueJobs } = await import("../src/lib/scheduler/runner");
    await enqueueDueJobs(new Date());
    const jobs = await db.select().from(scheduledJobs);

    const forUser = (id: number) => jobs.filter((j) => (j.payload as { userId?: number }).userId === id);
    expect(forUser(stale.id)).toHaveLength(0);
    expect(forUser(fresh.id).length).toBeGreaterThan(0);
    expect(forUser(ownerId).length).toBeGreaterThan(0);
    expect(jobs.filter((j) => j.jobType === "rss_ingest")).toHaveLength(1);
    await db.delete(users).where(eq(users.id, stale.id));
  });

  it("claims a job only once", async () => {
    const { db } = await import("../src/db");
    const { scheduledJobs } = await import("../src/db/schema");
    const { and, eq, or, lt } = await import("drizzle-orm");
    const [job] = await db
      .insert(scheduledJobs)
      .values({ jobType: "rss_ingest", idempotencyKey: "claim-test", payload: {} })
      .returning();
    const claim = () =>
      db
        .update(scheduledJobs)
        .set({ status: "running", lockedAt: new Date() })
        .where(
          and(
            eq(scheduledJobs.id, job.id),
            or(eq(scheduledJobs.status, "pending"), and(eq(scheduledJobs.status, "running"), lt(scheduledJobs.lockedAt, new Date(0)))),
          ),
        )
        .returning();
    const [a, b] = await Promise.all([claim(), claim()]);
    expect(a.length + b.length).toBe(1);
  });
});

describe("live bookmarks, notifications inbox & guest migration", () => {
  it("toggles server-side live bookmarks and migrates guest preferences + bookmarks on token creation", async () => {
    const { db } = await import("../src/db");
    const { bookmarks, rawArticles, sources, userPreferences } = await import(
      "../src/db/schema"
    );
    const { eq } = await import("drizzle-orm");

    const [src] = await db
      .select({ id: sources.id })
      .from(sources)
      .limit(1);
    const [raw] = await db
      .insert(rawArticles)
      .values({
        sourceId: src.id,
        canonicalUrl: `https://example.com/live-bm-${Date.now()}`,
        urlHash: `urlhash-bm-${Date.now()}`,
        title: "Live-Meldung für Lesezeichen-Test",
        summarySnippet: "Kurzer Auszug für Lesezeichen.",
        contentHash: `hash-bm-${Date.now()}`,
      })
      .returning({ id: rawArticles.id });

    // Create token with migrated language & local live bookmark
    const { POST: createToken } = await import(
      "../src/app/api/auth/token/route"
    );
    const createRes = await createToken(
      call(
        "/api/auth/token",
        "POST",
        {
          name: "Migrator",
          preferredLanguage: "de",
          // 99_999_999 stands for a local bookmark whose raw article was cleaned up.
          localBookmarkRawIds: [raw.id, 99_999_999],
        },
        { "cf-connecting-ip": "10.0.0.41" },
      ),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { user: { id: number } };

    const [prefs] = await db
      .select({ preferredLanguage: userPreferences.preferredLanguage })
      .from(userPreferences)
      .where(eq(userPreferences.userId, created.user.id))
      .limit(1);
    expect(prefs?.preferredLanguage).toBe("de");

    const migratedBm = await db
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.userId, created.user.id));
    expect(migratedBm.some((b) => b.rawArticleId === raw.id)).toBe(true);
    expect(migratedBm.some((b) => b.rawArticleId === 99_999_999)).toBe(false);

    // Toggle off & back on via API
    const { POST: toggleBm } = await import(
      "../src/app/api/articles/[id]/bookmark/route"
    );
    const offRes = await toggleBm(
      call(`/api/articles/${raw.id}/bookmark`, "POST", { kind: "live" }),
      { params: Promise.resolve({ id: String(raw.id) }) },
    );
    expect(offRes.status).toBe(200);
    expect((await offRes.json()) as { bookmarked: boolean }).toMatchObject({
      bookmarked: false,
      kind: "live",
    });

    const onRes = await toggleBm(
      call(`/api/articles/${raw.id}/bookmark`, "POST", { kind: "live" }),
      { params: Promise.resolve({ id: String(raw.id) }) },
    );
    expect(onRes.status).toBe(200);
    expect((await onRes.json()) as { bookmarked: boolean }).toMatchObject({
      bookmarked: true,
      kind: "live",
    });
  });

  it("lists and marks in-app notifications as read only for the authenticated user", async () => {
    const { GET, PATCH } = await import("../src/app/api/notifications/route");
    expect((await GET(call("/api/notifications", "GET"))).status).toBe(401);

    const { user } = await newTokenUser("10.0.0.42");
    const { db } = await import("../src/db");
    const { notifications } = await import("../src/db/schema");
    const [n1, n2] = await db
      .insert(notifications)
      .values([
        {
          userId: user.id,
          title: "Morgen-Briefing bereit",
          body: "5 Meldungen verfügbar",
          linkUrl: "/",
          type: "briefing",
        },
        {
          userId: user.id,
          title: "Monitoring-Update",
          body: "Neue Entwicklung erkannt",
          linkUrl: "/monitoring",
          type: "monitoring",
        },
      ])
      .returning({ id: notifications.id });

    const listRes = await GET(call("/api/notifications", "GET"));
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      unreadCount: number;
      items: Array<{ id: number; isRead: boolean }>;
    };
    expect(listData.unreadCount).toBe(2);
    expect(listData.items).toHaveLength(2);

    const markOne = await PATCH(
      call("/api/notifications", "PATCH", { id: n1.id }),
    );
    expect(markOne.status).toBe(200);
    expect((await markOne.json()) as { unreadCount: number }).toMatchObject({
      ok: true,
      unreadCount: 1,
    });

    const markAll = await PATCH(
      call("/api/notifications", "PATCH", { all: true }),
    );
    expect(markAll.status).toBe(200);
    expect((await markAll.json()) as { unreadCount: number }).toMatchObject({
      ok: true,
      unreadCount: 0,
    });
    expect(n2.id).toBeGreaterThan(0);
  });
});

describe("push subscriptions", () => {
  it("does not let another account take over a known endpoint without its keys", async () => {
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "test-public");
    vi.stubEnv("VAPID_PRIVATE_KEY", "test-private");
    const { POST: subscribe } = await import("../src/app/api/push/subscribe/route");
    const endpoint = `https://fcm.googleapis.com/fcm/send/takeover-${Date.now()}`;
    const keys = { p256dh: "A".repeat(87), auth: "B".repeat(22) };

    await newTokenUser("10.0.0.61");
    expect((await subscribe(call("/api/push/subscribe", "POST", { endpoint, keys }))).status).toBe(200);

    jar.clear();
    await newTokenUser("10.0.0.62");
    const stolen = await subscribe(
      call("/api/push/subscribe", "POST", {
        endpoint,
        keys: { p256dh: "C".repeat(87), auth: "D".repeat(22) },
      }),
    );
    expect(stolen.status).toBe(409);

    // The same browser (same keys) may move to the new account, e.g. after re-login.
    const moved = await subscribe(call("/api/push/subscribe", "POST", { endpoint, keys }));
    expect(moved.status).toBe(200);
    vi.unstubAllEnvs();
  });
});
