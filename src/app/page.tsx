import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  briefings,
  generatedArticles,
  interests,
  monitoringEvents,
  monitoringTopics,
  rawArticles,
  readingHistory,
  sourceCitations,
  sources,
} from "@/db/schema";
import { DEFAULT_CATEGORIES } from "@/db/seed";
import { AppShell } from "@/components/app-shell";
import {
  HeuteFeed,
  type BriefingArticleCard,
  type LiveNewsCard,
} from "@/components/heute-feed";
import { parseFeedCategory, parseFeedView } from "@/lib/feed-view";
import { classifyArticleCategory } from "@/lib/pipeline/classify";
import { groupLiveFeedItems } from "@/lib/pipeline/clustering";
import { cleanFeedSummary, isSponsoredOrPaywallTitle } from "@/lib/pipeline/rss";
import { getShellContext } from "@/lib/queries/shell";
import {
  formatGermanFullDate,
  formatGermanShortDateTime,
  formatGermanTime,
  getBerlinDateKey,
  getBerlinParts,
} from "@/lib/timezone";

export const dynamic = "force-dynamic";

function formatDateKeyGerman(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  if (!y || !m || !d) return dateKey;
  return `${d}.${m}.${y}`;
}

export default async function HeutePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const query = await searchParams;
  const initialView = parseFeedView(query.ansicht);
  const initialCategory = parseFeedCategory(query.kategorie);
  const shell = await getShellContext();
  const effectiveUserId = shell.effectiveUserId;
  const prefs = shell.prefs;
  const todayKey = getBerlinDateKey();

  // Wave 1: independent reads run concurrently (guests skip interests DB roundtrip).
  const [userInterests, rawRows, todayBriefings, activeTopics] =
    await Promise.all([
      shell.isGuest
        ? Promise.resolve(
            DEFAULT_CATEGORIES.map((c) => ({
              slug: c.slug,
              name: c.name,
              priority: c.priority,
              sortOrder: c.sortOrder,
              enabled: true,
            })),
          )
        : db
            .select({
              slug: interests.slug,
              name: interests.name,
              priority: interests.priority,
              sortOrder: interests.sortOrder,
              enabled: interests.enabled,
            })
            .from(interests)
            .where(
              and(
                eq(interests.userId, effectiveUserId),
                eq(interests.enabled, true),
              ),
            )
            .orderBy(asc(interests.sortOrder)),
      db
        .select({
          id: rawArticles.id,
          title: rawArticles.title,
          summarySnippet: rawArticles.summarySnippet,
          canonicalUrl: rawArticles.canonicalUrl,
          publishedAt: rawArticles.publishedAt,
          fetchedAt: rawArticles.fetchedAt,
          contentHash: rawArticles.contentHash,
          language: rawArticles.language,
          sourceName: sources.name,
          categorySlug: sources.categorySlug,
          credibilityScore: sources.credibilityScore,
        })
        .from(rawArticles)
        .leftJoin(sources, eq(rawArticles.sourceId, sources.id))
        .orderBy(desc(rawArticles.fetchedAt), desc(rawArticles.publishedAt))
        .limit(100),
      db
        .select({
          id: briefings.id,
          briefingDate: briefings.briefingDate,
          edition: briefings.edition,
          isDemo: briefings.isDemo,
          introSummary: briefings.introSummary,
          publishedAt: briefings.publishedAt,
        })
        .from(briefings)
        .where(
          and(
            eq(briefings.userId, effectiveUserId),
            eq(briefings.briefingDate, todayKey),
          ),
        ),
      db
        .select({
          id: monitoringTopics.id,
          title: monitoringTopics.title,
          lastChangedAt: monitoringTopics.lastChangedAt,
        })
        .from(monitoringTopics)
        .where(
          shell.isGuest
            ? and(
                eq(monitoringTopics.userId, effectiveUserId),
                eq(monitoringTopics.status, "active"),
                eq(monitoringTopics.isDefault, true),
              )
            : and(
                eq(monitoringTopics.userId, effectiveUserId),
                eq(monitoringTopics.status, "active"),
              ),
        )
        .orderBy(desc(monitoringTopics.lastChangedAt))
        .limit(4),
    ]);

  const catNameMap = new Map(userInterests.map((c) => [c.slug, c.name]));
  const futureCutoffMs = new Date().getTime() + 10 * 60_000;

  const preparedRaw = rawRows
    .filter((r) => !isSponsoredOrPaywallTitle(r.title))
    .map((r) => {
      const pub = r.publishedAt ?? r.fetchedAt;
      const summary = cleanFeedSummary(r.summarySnippet, 360);
      const catSlug = classifyArticleCategory(r.title, summary, r.categorySlug);
      const isUpcoming = pub.getTime() > futureCutoffMs;
      return {
        id: r.id,
        title: r.title,
        summary,
        categorySlug: catSlug,
        categoryName: catNameMap.get(catSlug) || catSlug,
        sourceName: r.sourceName || "Quelle",
        sourceUrl: r.canonicalUrl,
        contentHash: r.contentHash,
        credibilityScore: r.credibilityScore ?? 75,
        language: r.language || "de",
        publishedAtLabel: formatGermanShortDateTime(pub),
        publishedAtMs: pub.getTime(),
        isUpcoming,
      };
    })
    .sort((a, b) => {
      // Keep current stories above scheduled future agenda items
      if (a.isUpcoming !== b.isUpcoming) return a.isUpcoming ? 1 : -1;
      return b.publishedAtMs - a.publishedAtMs;
    });

  const liveItems: LiveNewsCard[] = groupLiveFeedItems(preparedRaw).map(
    (item) => ({
      id: item.id,
      title: item.title,
      summary: item.summary,
      categorySlug: item.categorySlug,
      categoryName: item.categoryName,
      sourceName: item.sourceName,
      sourceUrl: item.sourceUrl,
      language: item.language,
      publishedAtLabel: item.publishedAtLabel,
      publishedAtMs: item.publishedAtMs,
      isUpcoming: item.isUpcoming,
      relatedSources: item.relatedSources,
    }),
  );

  let latestBriefings = todayBriefings;
  if (latestBriefings.length === 0) {
    const fallbackRows = await db
      .select({
        id: briefings.id,
        briefingDate: briefings.briefingDate,
        edition: briefings.edition,
        isDemo: briefings.isDemo,
        introSummary: briefings.introSummary,
        publishedAt: briefings.publishedAt,
      })
      .from(briefings)
      .where(eq(briefings.userId, effectiveUserId))
      .orderBy(desc(briefings.briefingDate), desc(briefings.publishedAt))
      .limit(2);
    if (fallbackRows.length > 0) {
      const targetDate = fallbackRows[0].briefingDate;
      latestBriefings = fallbackRows.filter(
        (b) => b.briefingDate === targetDate,
      );
    }
  }

  const briefingDateKey = latestBriefings[0]?.briefingDate ?? null;
  const isFallbackDate = Boolean(briefingDateKey && briefingDateKey !== todayKey);
  const briefingDateLabel = briefingDateKey
    ? formatDateKeyGerman(briefingDateKey)
    : null;

  const morningRow =
    latestBriefings.find((b) => b.edition === "morning") ?? null;
  const eveningRow =
    latestBriefings.find((b) => b.edition === "evening") ?? null;

  const briefingIds = [morningRow?.id, eveningRow?.id].filter(
    (id): id is number => Boolean(id),
  );
  const topicIds = activeTopics.map((t) => t.id);

  // Wave 2: briefing articles (explicit projection) + monitoring events in parallel.
  const [articlesRows, recentEvents] = await Promise.all([
    briefingIds.length > 0
      ? db
          .select({
            id: generatedArticles.id,
            briefingId: generatedArticles.briefingId,
            slug: generatedArticles.slug,
            headline: generatedArticles.headline,
            categorySlug: generatedArticles.categorySlug,
            categoryName: generatedArticles.categoryName,
            summary: generatedArticles.summary,
            readingTimeMinutes: generatedArticles.readingTimeMinutes,
            isUpdate: generatedArticles.isUpdate,
            isDemo: generatedArticles.isDemo,
            publishedAt: generatedArticles.publishedAt,
          })
          .from(generatedArticles)
          .where(inArray(generatedArticles.briefingId, briefingIds))
          .orderBy(desc(generatedArticles.significanceScore))
      : Promise.resolve([]),
    topicIds.length > 0
      ? db
          .select({
            topicId: monitoringEvents.topicId,
            title: monitoringEvents.title,
            detectedAt: monitoringEvents.detectedAt,
          })
          .from(monitoringEvents)
          .where(inArray(monitoringEvents.topicId, topicIds))
          .orderBy(desc(monitoringEvents.detectedAt))
          .limit(16)
      : Promise.resolve([]),
  ]);

  const articleIds = articlesRows.map((a) => a.id);

  // Wave 3: citations + reading history in parallel.
  const [citationRows, readRows] = await Promise.all([
    articleIds.length > 0
      ? db
          .select({
            articleId: sourceCitations.articleId,
            publisher: sourceCitations.publisher,
          })
          .from(sourceCitations)
          .where(inArray(sourceCitations.articleId, articleIds))
      : Promise.resolve([]),
    !shell.isGuest && shell.user && articleIds.length > 0
      ? db
          .select({ articleId: readingHistory.articleId })
          .from(readingHistory)
          .where(
            and(
              eq(readingHistory.userId, shell.user.id),
              inArray(readingHistory.articleId, articleIds),
            ),
          )
      : Promise.resolve([]),
  ]);

  const citationPublishers = new Map<number, string[]>();
  for (const c of citationRows) {
    const list = citationPublishers.get(c.articleId) ?? [];
    if (!list.includes(c.publisher)) list.push(c.publisher);
    citationPublishers.set(c.articleId, list);
  }

  const readSet = new Set(readRows.map((r) => r.articleId));

  const toCard = (a: (typeof articlesRows)[number]): BriefingArticleCard => {
    const pubs = citationPublishers.get(a.id) ?? [];
    return {
      id: a.id,
      slug: a.slug,
      headline: a.headline,
      categorySlug: a.categorySlug,
      categoryName: a.categoryName,
      summary: a.summary,
      readingTimeMinutes: a.readingTimeMinutes,
      isUpdate: a.isUpdate,
      isDemo: a.isDemo,
      publishedAtLabel: `${formatGermanTime(a.publishedAt)} Uhr`,
      sourceCount: Math.max(1, pubs.length),
      sourceNames: pubs,
      isRead: readSet.has(a.id),
    };
  };

  const morningBriefing = morningRow
    ? {
        id: morningRow.id,
        isDemo: morningRow.isDemo,
        introSummary: morningRow.introSummary,
        articles: articlesRows
          .filter((a) => a.briefingId === morningRow.id)
          .map(toCard),
      }
    : null;

  const eveningBriefing = eveningRow
    ? {
        id: eveningRow.id,
        isDemo: eveningRow.isDemo,
        introSummary: eveningRow.introSummary,
        articles: articlesRows
          .filter((a) => a.briefingId === eveningRow.id)
          .map(toCard),
      }
    : null;

  const latestEventByTopic = new Map<number, string>();
  for (const evt of recentEvents) {
    if (!latestEventByTopic.has(evt.topicId)) {
      latestEventByTopic.set(evt.topicId, evt.title);
    }
  }

  const monitoringItems = activeTopics.map((t) => ({
    id: t.id,
    title: t.title,
    lastEventTitle: latestEventByTopic.get(t.id) ?? null,
    lastChangedLabel: t.lastChangedAt
      ? formatGermanShortDateTime(t.lastChangedAt)
      : "Aktiv",
  }));

  const berlinParts = getBerlinParts();
  const baseGreeting =
    berlinParts.hour < 12
      ? "Guten Morgen"
      : berlinParts.hour < 18
        ? "Guten Tag"
        : "Guten Abend";

  const showName =
    !shell.isGuest &&
    shell.user?.name &&
    shell.user.name !== "Leser" &&
    shell.user.name !== "Redaktion";
  const greeting = showName ? `${baseGreeting}, ${shell.user!.name}` : baseGreeting;

  return (
    <AppShell
      isGuest={shell.isGuest}
      userName={shell.user?.name}
      activeMonitoringCount={shell.activeMonitoringCount}
      unreadNotificationCount={shell.unreadNotificationCount}
      nextBriefingLabel={shell.nextBriefingLabel}
      nextBriefingCountdown={shell.nextBriefingCountdown}
    >
      <HeuteFeed
        isGuest={shell.isGuest}
        preferredLanguage={
          ((prefs?.preferredLanguage as "all" | "de" | "en") || "all")
        }
        dateLabel={formatGermanFullDate()}
        greeting={greeting}
        morningTime={prefs?.morningTime || "08:00"}
        eveningTime={prefs?.eveningTime || "20:00"}
        briefingDateLabel={briefingDateLabel}
        initialView={initialView}
        initialCategory={initialCategory}
        isFallbackDate={isFallbackDate}
        liveItems={liveItems}
        morningBriefing={morningBriefing}
        eveningBriefing={eveningBriefing}
        categories={userInterests.map((i) => ({ slug: i.slug, name: i.name }))}
        monitoringItems={monitoringItems}
      />
    </AppShell>
  );
}
