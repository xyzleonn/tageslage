import { and, count, eq, sql } from "drizzle-orm";
import { db, ensureDatabaseSchema } from "./index";
import {
  DEFAULT_AI_CONFIG,
  articleRevisions,
  briefings,
  generatedArticles,
  interests,
  monitoringTopics,
  sourceCitations,
  sources,
  storyClusters,
  userPreferences,
  users,
} from "./schema";
import { getBerlinDateKey } from "@/lib/timezone";

const OLD_BUNDESTAG_FEED = "https://www.bundestag.de/static/appdata/includes/rss/aktuelle_meldungen.rss";
const BUNDESTAG_FEED = "https://www.bundestag.de/static/appdata/includes/rss/aktuellethemen.rss";

export const DEFAULT_CATEGORIES = [
  {
    slug: "ki-chatgpt",
    name: "KI & ChatGPT",
    description: "Modelle, Forschung, KI-Regulierung und Entwicklerwerkzeuge.",
    priority: 9,
    sortOrder: 0,
  },
  {
    slug: "technologie-programmierung",
    name: "Technologie & Programmierung",
    description: "Softwareentwicklung, Open Source, Hardware und Sicherheit.",
    priority: 8,
    sortOrder: 1,
  },
  {
    slug: "politik-weltgeschehen",
    name: "Politik & Weltgeschehen",
    description: "Bundespolitik, Europa, Geopolitik und Gesetzgebung.",
    priority: 8,
    sortOrder: 2,
  },
  {
    slug: "deutschland",
    name: "Deutschland",
    description: "Meldungen aus Politik, Gesellschaft und Alltag in Deutschland.",
    priority: 8,
    sortOrder: 3,
  },
  {
    slug: "wirtschaft-finanzen",
    name: "Wirtschaft & Finanzen",
    description: "Märkte, Geldpolitik, Konjunktur und Unternehmensmeldungen.",
    priority: 7,
    sortOrder: 4,
  },
  {
    slug: "gaming",
    name: "Gaming",
    description: "Spiele-Releases, Engines, Studios und Plattform-Updates.",
    priority: 6,
    sortOrder: 5,
  },
  {
    slug: "gesellschaft-psychologie",
    name: "Gesellschaft & Psychologie",
    description: "Forschung, Arbeitswelt, Medienkultur und Soziales.",
    priority: 6,
    sortOrder: 6,
  },
] as const;

export const DEFAULT_SOURCES = [
  {
    name: "Tagesschau",
    url: "https://www.tagesschau.de",
    feedUrl: "https://www.tagesschau.de/infoservices/alle-meldungen-100~rss2.xml",
    categorySlug: "politik-weltgeschehen",
    sourceType: "journalism",
    credibilityScore: 95,
    language: "de",
  },
  {
    name: "Deutschlandfunk",
    url: "https://www.deutschlandfunk.de",
    feedUrl: "https://www.deutschlandfunk.de/nachrichten-100.rss",
    categorySlug: "politik-weltgeschehen",
    sourceType: "journalism",
    credibilityScore: 95,
    language: "de",
  },
  {
    name: "WDR Aktuell",
    url: "https://www1.wdr.de",
    feedUrl: "https://www1.wdr.de/uebersicht-100.feed",
    categorySlug: "deutschland",
    sourceType: "journalism",
    credibilityScore: 92,
    language: "de",
  },
  {
    name: "Deutscher Bundestag",
    url: "https://www.bundestag.de",
    feedUrl: BUNDESTAG_FEED,
    categorySlug: "politik-weltgeschehen",
    sourceType: "official",
    credibilityScore: 99,
    language: "de",
  },
  {
    name: "Bundesregierung",
    url: "https://www.bundesregierung.de",
    feedUrl:
      "https://www.bundesregierung.de/service/rss/breg-de/1151246/feed.xml",
    categorySlug: "politik-weltgeschehen",
    sourceType: "official",
    credibilityScore: 98,
    language: "de",
  },
  {
    name: "Heise Online",
    url: "https://www.heise.de",
    feedUrl: "https://www.heise.de/rss/heise-atom.xml",
    categorySlug: "technologie-programmierung",
    sourceType: "tech",
    credibilityScore: 90,
    language: "de",
  },
  {
    name: "Golem.de",
    url: "https://www.golem.de",
    feedUrl: "https://rss.golem.de/rss.php?feed=ATOM1.0",
    categorySlug: "technologie-programmierung",
    sourceType: "tech",
    credibilityScore: 88,
    language: "de",
  },
  {
    name: "ComputerBase",
    url: "https://www.computerbase.de",
    feedUrl: "https://www.computerbase.de/rss/news.xml",
    categorySlug: "technologie-programmierung",
    sourceType: "tech",
    credibilityScore: 88,
    language: "de",
  },
  {
    name: "OpenAI News",
    url: "https://openai.com/news",
    feedUrl: "https://openai.com/news/rss.xml",
    categorySlug: "ki-chatgpt",
    sourceType: "official",
    credibilityScore: 92,
    language: "en",
  },
  {
    name: "Google DeepMind",
    url: "https://deepmind.google",
    feedUrl: "https://blog.google/technology/google-deepmind/rss/",
    categorySlug: "ki-chatgpt",
    sourceType: "official",
    credibilityScore: 94,
    language: "en",
  },
  {
    name: "GitHub Blog",
    url: "https://github.blog",
    feedUrl: "https://github.blog/feed/",
    categorySlug: "technologie-programmierung",
    sourceType: "official",
    credibilityScore: 91,
    language: "en",
  },
  {
    name: "NVIDIA Blog",
    url: "https://blogs.nvidia.com",
    feedUrl: "https://blogs.nvidia.com/feed/",
    categorySlug: "ki-chatgpt",
    sourceType: "official",
    credibilityScore: 90,
    language: "en",
  },
  {
    name: "Steam News",
    url: "https://store.steampowered.com",
    feedUrl: "https://store.steampowered.com/feeds/news.xml",
    categorySlug: "gaming",
    sourceType: "official",
    credibilityScore: 86,
    language: "en",
  },
  {
    name: "Tagesschau Wirtschaft",
    url: "https://www.tagesschau.de/wirtschaft",
    feedUrl: "https://www.tagesschau.de/wirtschaft/index~rss2.xml",
    categorySlug: "wirtschaft-finanzen",
    sourceType: "journalism",
    credibilityScore: 94,
    language: "de",
  },
  {
    name: "Tagesschau Gesellschaft",
    url: "https://www.tagesschau.de/inland/gesellschaft",
    feedUrl: "https://www.tagesschau.de/inland/gesellschaft/index~rss2.xml",
    categorySlug: "gesellschaft-psychologie",
    sourceType: "journalism",
    credibilityScore: 95,
    language: "de",
  },
] as const;

export async function seedSourcesIfEmpty(): Promise<void> {
  await ensureDatabaseSchema();
  const [{ value }] = await db.select({ value: count() }).from(sources);
  if (value === 0) {
    await db
      .insert(sources)
      .values([...DEFAULT_SOURCES])
      .onConflictDoNothing({ target: sources.feedUrl });
    return;
  }

  // Fast check: only run one-time legacy migrations when legacy rows actually exist.
  const [legacyCheck] = await db
    .select({
      hasBrokenFeed: sql<boolean>`EXISTS (SELECT 1 FROM sources WHERE feed_url IN ('https://www.bundesverfassungsgericht.de/SiteGlobals/Functions/RSSFeed/DE/RSSNewsfeed/RSSNewsfeed.xml', 'https://www.deutschlandfunkkultur.de/aktuell-100.rss'))`,
      needsBundestagFeedUpdate: sql<boolean>`EXISTS (SELECT 1 FROM sources WHERE feed_url = ${OLD_BUNDESTAG_FEED}) AND NOT EXISTS (SELECT 1 FROM sources WHERE feed_url = ${BUNDESTAG_FEED})`,
      hasLegacyNrw: sql<boolean>`EXISTS (SELECT 1 FROM interests WHERE slug = 'deutschland-nrw') OR EXISTS (SELECT 1 FROM sources WHERE category_slug = 'deutschland-nrw') OR EXISTS (SELECT 1 FROM generated_articles WHERE category_slug = 'deutschland-nrw') OR EXISTS (SELECT 1 FROM monitoring_topics WHERE slug = 'ip-adressspeicherung-in-deutschland' AND is_default = true)`,
    })
    .from(sources)
    .limit(1);

  if (legacyCheck?.hasBrokenFeed) {
    await Promise.all([
      db
        .update(sources)
        .set({
          name: "Bundesregierung",
          url: "https://www.bundesregierung.de",
          feedUrl:
            "https://www.bundesregierung.de/service/rss/breg-de/1151246/feed.xml",
          lastError: null,
          errorCount: 0,
        })
        .where(
          eq(
            sources.feedUrl,
            "https://www.bundesverfassungsgericht.de/SiteGlobals/Functions/RSSFeed/DE/RSSNewsfeed/RSSNewsfeed.xml",
          ),
        ),
      db
        .update(sources)
        .set({
          name: "Tagesschau Gesellschaft",
          url: "https://www.tagesschau.de/inland/gesellschaft",
          feedUrl: "https://www.tagesschau.de/inland/gesellschaft/index~rss2.xml",
          lastError: null,
          errorCount: 0,
        })
        .where(
          eq(
            sources.feedUrl,
            "https://www.deutschlandfunkkultur.de/aktuell-100.rss",
          ),
        ),
    ]);
  }

  if (legacyCheck?.needsBundestagFeedUpdate) {
    // Keep the source ID and article history. Do not merge two existing sources
    // or overwrite an independently configured replacement.
    await db
      .update(sources)
      .set({
        feedUrl: BUNDESTAG_FEED,
        etag: null,
        lastModified: null,
        lastFetchedAt: null,
        lastError: null,
        errorCount: 0,
      })
      .where(and(
        eq(sources.feedUrl, OLD_BUNDESTAG_FEED),
        sql`NOT EXISTS (SELECT 1 FROM sources AS replacement WHERE replacement.feed_url = ${BUNDESTAG_FEED})`,
      ));
  }

  if (legacyCheck?.hasLegacyNrw) {
    await migrateToNeutralDefaults();
  }
}

/**
 * Existing databases still carry the former personal defaults: the NRW category and a
 * public "IP-Adressspeicherung" monitoring topic that guests could see. Rename the
 * category everywhere and stop exposing that topic to guests. No data is deleted.
 */
async function migrateToNeutralDefaults(): Promise<void> {
  const neutral = DEFAULT_CATEGORIES.find((c) => c.slug === "deutschland");
  if (!neutral) return;
  await Promise.all([
    // Users who already have the new category keep it; their legacy row is removed below.
    db
      .update(interests)
      .set({ slug: neutral.slug, name: neutral.name, description: neutral.description })
      .where(
        and(
          eq(interests.slug, "deutschland-nrw"),
          sql`NOT EXISTS (SELECT 1 FROM interests i2 WHERE i2.user_id = ${interests.userId} AND i2.slug = ${neutral.slug})`,
        ),
      ),
    db
      .update(generatedArticles)
      .set({ categorySlug: neutral.slug, categoryName: neutral.name })
      .where(eq(generatedArticles.categorySlug, "deutschland-nrw")),
    db
      .update(sources)
      .set({ categorySlug: neutral.slug })
      .where(eq(sources.categorySlug, "deutschland-nrw")),
    db
      .update(storyClusters)
      .set({ categorySlug: neutral.slug })
      .where(eq(storyClusters.categorySlug, "deutschland-nrw")),
    db
      .update(monitoringTopics)
      .set({ isDefault: false })
      .where(
        and(
          eq(monitoringTopics.slug, "ip-adressspeicherung-in-deutschland"),
          eq(monitoringTopics.isDefault, true),
        ),
      ),
  ]);
  await db.delete(interests).where(eq(interests.slug, "deutschland-nrw"));
}

export async function seedUserDefaults(userId: number): Promise<void> {
  await ensureDatabaseSchema();

  // Preferences
  await db
    .insert(userPreferences)
    .values({
      userId,
      theme: "system",
      timezone: "Europe/Berlin",
      morningTime: "08:00",
      eveningTime: "20:00",
      researchDepth: "balanced",
      dailyTokenLimit: Number(process.env.DAILY_TOKEN_LIMIT ?? 250000),
      dailySpendLimitUsd: Number(process.env.DAILY_SPEND_LIMIT_USD ?? 2.5),
      aiConfig: DEFAULT_AI_CONFIG,
    })
    .onConflictDoNothing({ target: userPreferences.userId });

  // Interests
  for (const cat of DEFAULT_CATEGORIES) {
    await db
      .insert(interests)
      .values({
        userId,
        slug: cat.slug,
        name: cat.name,
        description: cat.description,
        priority: cat.priority,
        sortOrder: cat.sortOrder,
        enabled: true,
      })
      .onConflictDoNothing();
  }
}

export async function seedDemoBriefingIfEmpty(userId: number): Promise<void> {
  await ensureDatabaseSchema();
  const [{ value }] = await db
    .select({ value: count() })
    .from(briefings)
    .where(eq(briefings.userId, userId));

  if (value > 0) return;

  const dateKey = getBerlinDateKey();
  const [briefing] = await db
    .insert(briefings)
    .values({
      userId,
      briefingDate: dateKey,
      edition: "morning",
      title: "Morgen-Briefing — Vorschau-Ausgabe",
      introSummary:
        "Diese Vorschau zeigt das redaktionelle Format von tageslage. Starte in den Einstellungen oder über „Jetzt generieren“ eine Live-Recherche, um echte, tagesaktuelle Quellen auszuwerten.",
      totalReadingMinutes: 4,
      status: "published",
      isDemo: true,
      publishedAt: new Date(),
    })
    .returning();

  if (!briefing) return;

  const demoArticles = [
    {
      slug: `demo-willkommen-${dateKey}-u${userId}`,
      headline: "Vorschau: So sieht eine Meldung in tageslage. aus",
      categorySlug: "politik-weltgeschehen",
      categoryName: "Politik & Weltgeschehen",
      summary:
        "Jede Meldung beginnt mit einer kurzen Zusammenfassung. Darunter folgen Hintergrund, Einordnung und die Quellen, auf denen sie beruht.",
      background:
        "tageslage. liest die ausgewählten Quellen, bündelt ähnliche Meldungen und trennt bestätigte Fakten von offenen Fragen.",
      whyItMatters:
        "So bleibt nachvollziehbar, was gesichert ist, was noch unklar ist und woher eine Aussage stammt.",
      confirmedFacts: [
        "Diese Meldung ist eine klar gekennzeichnete Vorschau und enthält keine Nachricht.",
        "Quellen und Themen lassen sich in den Einstellungen und unter „Themen wählen“ anpassen.",
      ],
      remainingUncertainties: [
        "Echte Meldungen erscheinen, sobald die konfigurierten Quellen abgerufen wurden.",
      ],
      readingTimeMinutes: 1,
      isUpdate: false,
      significanceScore: 50,
      citations: [
        {
          title: "tageslage. auf GitHub",
          url: "https://github.com/xyzleonn/tageslage",
          publisher: "tageslage.",
          credibilityLabel: "Projekt",
          evidenceSnippet: "Beschreibung des Projekts und seiner Funktionen.",
        },
      ],
    },
  ];

  for (const item of demoArticles) {
    const [article] = await db
      .insert(generatedArticles)
      .values({
        briefingId: briefing.id,
        userId,
        slug: item.slug,
        headline: item.headline,
        categorySlug: item.categorySlug,
        categoryName: item.categoryName,
        summary: item.summary,
        background: item.background,
        whyItMatters: item.whyItMatters,
        confirmedFacts: item.confirmedFacts,
        remainingUncertainties: item.remainingUncertainties,
        relatedDevelopments: [],
        readingTimeMinutes: item.readingTimeMinutes,
        isUpdate: item.isUpdate,
        significanceScore: item.significanceScore,
        isDemo: true,
        publishedAt: new Date(),
      })
      .returning();

    if (article) {
      for (const cit of item.citations) {
        await db.insert(sourceCitations).values({
          articleId: article.id,
          title: cit.title,
          url: cit.url,
          publisher: cit.publisher,
          credibilityLabel: cit.credibilityLabel,
          evidenceSnippet: cit.evidenceSnippet,
        });
      }
      await db.insert(articleRevisions).values({
        articleId: article.id,
        version: 1,
        changeNote: "Initiale Vorschau-Ausgabe erstellt",
        snapshot: {
          headline: item.headline,
          summary: item.summary,
        },
      });
    }
  }
}

const globalForSeed = globalThis as unknown as {
  __briefOwnerId?: number;
  __briefOwnerPromise?: Promise<number>;
};

export async function ensureBootstrapOwner(): Promise<number> {
  await ensureDatabaseSchema();
  if (globalForSeed.__briefOwnerId) {
    return globalForSeed.__briefOwnerId;
  }
  if (globalForSeed.__briefOwnerPromise) {
    return globalForSeed.__briefOwnerPromise;
  }

  const init = (async () => {
    // Fast path for already-initialized production databases: single query check
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "owner"))
      .limit(1);

    if (existing.length > 0) {
      globalForSeed.__briefOwnerId = existing[0].id;
      return existing[0].id;
    }

    await seedSourcesIfEmpty();

    const [owner] = await db
      .insert(users)
      .values({
        email: null,
        name: "Redaktion",
        passwordHash: "",
        role: "owner",
      })
      .onConflictDoNothing()
      .returning({ id: users.id });

    if (!owner) {
      const [raced] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "owner"))
        .limit(1);
      if (!raced) throw new Error("Owner konnte nicht initialisiert werden.");
      globalForSeed.__briefOwnerId = raced.id;
      return raced.id;
    }

    await seedUserDefaults(owner.id);
    await seedDemoBriefingIfEmpty(owner.id);
    globalForSeed.__briefOwnerId = owner.id;
    return owner.id;
  })();

  globalForSeed.__briefOwnerPromise = init.catch((err) => {
    globalForSeed.__briefOwnerPromise = undefined;
    throw err;
  });

  return globalForSeed.__briefOwnerPromise;
}
