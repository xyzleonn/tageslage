import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, inArray } from "drizzle-orm";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { db } from "@/db";
import {
  articleRevisions,
  bookmarks,
  briefings,
  generatedArticles,
  rawArticles,
  sourceCitations,
} from "@/db/schema";
import { AppShell } from "@/components/app-shell";
import { ArticleActions } from "@/components/article-actions";
import { ArticleImage } from "@/components/article-image";
import { KeyFigures } from "@/components/key-figures";
import {
  feedHref,
  feedViewForEdition,
  parseFeedCategory,
} from "@/lib/feed-view";
import { ensureArticleImage } from "@/lib/pipeline/images";
import { requireShellContext } from "@/lib/queries/shell";
import { formatGermanShortDateTime } from "@/lib/timezone";

export const dynamic = "force-dynamic";

export default async function ArticleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const shell = await requireShellContext();
  const [{ slug }, query] = await Promise.all([params, searchParams]);

  const [article] = await db
    .select()
    .from(generatedArticles)
    .where(
      and(
        eq(generatedArticles.slug, slug),
        eq(generatedArticles.userId, shell.effectiveUserId),
      ),
    )
    .limit(1);

  if (!article) {
    notFound();
  }

  const [citations, revisions, bookmarkRows, briefingRows] = await Promise.all([
    db
      .select()
      .from(sourceCitations)
      .where(eq(sourceCitations.articleId, article.id)),
    db
      .select()
      .from(articleRevisions)
      .where(eq(articleRevisions.articleId, article.id))
      .orderBy(desc(articleRevisions.version)),
    !shell.isGuest && shell.user
      ? db
          .select({ id: bookmarks.id })
          .from(bookmarks)
          .where(
            and(
              eq(bookmarks.userId, shell.user.id),
              eq(bookmarks.articleId, article.id),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
    article.briefingId
      ? db
          .select({ edition: briefings.edition })
          .from(briefings)
          .where(eq(briefings.id, article.briefingId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const backHref = feedHref({
    view: feedViewForEdition(briefingRows[0]?.edition),
    category: parseFeedCategory(query.kategorie),
  });

  const bookmarkRow = bookmarkRows[0] ?? null;

  // Older articles have no stored image: fall back to the images of their sources.
  let imageUrl = article.imageUrl;
  if (!imageUrl) {
    const ids = citations
      .map((c) => c.rawArticleId)
      .filter((v): v is number => v !== null);
    if (ids.length > 0) {
      const raws = await db
        .select({
          id: rawArticles.id,
          url: rawArticles.canonicalUrl,
          imageUrl: rawArticles.imageUrl,
        })
        .from(rawArticles)
        .where(inArray(rawArticles.id, ids));
      imageUrl =
        raws.find((r) => r.imageUrl)?.imageUrl ??
        (raws[0]
          ? await ensureArticleImage(raws[0].id, raws[0].url, null)
          : null);
    }
  }

  return (
    <AppShell
      isGuest={shell.isGuest}
      userName={shell.user?.name}
      activeMonitoringCount={shell.activeMonitoringCount}
      unreadNotificationCount={shell.unreadNotificationCount}
      nextBriefingLabel={shell.nextBriefingLabel}
      nextBriefingCountdown={shell.nextBriefingCountdown}
    >
      <article className="mx-auto max-w-[68ch] space-y-8">
        {/* Top Navigation Row */}
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Zurück zu Heute</span>
          </Link>

          <ArticleActions
            articleId={article.id}
            headline={article.headline}
            initialBookmarked={Boolean(bookmarkRow)}
            isGuest={shell.isGuest}
            kind="briefing"
            localMeta={{
              key: `briefing-${article.id}`,
              href: `/artikel/${article.slug}`,
              headline: article.headline,
              summary: article.summary,
              categorySlug: article.categorySlug,
              categoryName: article.categoryName,
              readingTimeMinutes: article.readingTimeMinutes,
              publishedLabel: formatGermanShortDateTime(article.publishedAt),
            }}
          />
        </div>

        {/* Header */}
        <header className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span className="font-medium uppercase tracking-wider text-[var(--text-primary)]">
              {article.categoryName}
            </span>
            <span>·</span>
            <span className="tabular-nums">
              {formatGermanShortDateTime(article.publishedAt)} Uhr
            </span>
            <span>·</span>
            <span className="tabular-nums">
              {article.readingTimeMinutes} Min. Lesezeit
            </span>
            <span>·</span>
            <span className="tabular-nums">{citations.length} Quellen</span>
            {article.isDemo && (
              <span className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 text-[11px] text-[var(--status-update)]">
                Vorschau
              </span>
            )}
          </div>

          <h1 className="font-editorial text-3xl font-medium leading-[1.18] tracking-tight sm:text-4xl">
            {article.headline}
          </h1>

          {/* Compact Summary Highlight */}
          <div className="border-l-2 border-[var(--text-primary)] pl-4 py-1">
            <p className="text-base leading-relaxed text-[var(--text-primary)]">
              {article.summary}
            </p>
          </div>
        </header>

        <ArticleImage
          src={imageUrl}
          publisher={citations[0]?.publisher ?? "Originalquelle"}
          alt={article.headline}
        />

        <KeyFigures
          text={[article.summary, article.background, article.whyItMatters, ...(article.confirmedFacts || [])].join(" ")}
        />

        {/* Background */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Einordnung & Hintergrund
          </h2>
          <p className="text-[15px] leading-[1.7] text-[var(--text-secondary)]">
            {article.background}
          </p>
        </section>

        {/* Why it matters */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Warum das wichtig ist
          </h2>
          <p className="text-[15px] leading-[1.7] text-[var(--text-primary)]">
            {article.whyItMatters}
          </p>
        </section>

        {/* Verified Facts vs Open Questions */}
        <section className="grid gap-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:grid-cols-2">
          <div className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--status-new)]">
              Verifizierte Fakten
            </h2>
            <ul className="space-y-2 text-sm leading-relaxed text-[var(--text-primary)]">
              {(article.confirmedFacts || []).map((fact, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-new)]" />
                  <span>{fact}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--status-update)]">
              Offene Fragen & Unsicherheiten
            </h2>
            {(article.remainingUncertainties || []).length > 0 ? (
              <ul className="space-y-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                {article.remainingUncertainties.map((u, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-update)]" />
                    <span>{u}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--text-muted)]">
                Aktuell keine wesentlichen offenen Fragen dokumentiert.
              </p>
            )}
          </div>
        </section>

        {/* Sources & Evidence */}
        <section className="space-y-3 border-t border-[var(--border-hairline)] pt-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Quellen & Belege ({citations.length})
          </h2>
          <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {citations.map((cit) => (
              <a
                key={cit.id}
                href={cit.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start justify-between gap-3 p-3.5 transition-colors hover:bg-[var(--bg-subtle)]/60"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {cit.publisher}
                    </span>
                    <span className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                      {cit.credibilityLabel}
                    </span>
                  </div>
                  <p className="truncate text-sm text-[var(--text-secondary)]">
                    {cit.title}
                  </p>
                </div>
                <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              </a>
            ))}
          </div>
        </section>

        {/* Related Developments */}
        {(article.relatedDevelopments || []).length > 0 && (
          <section className="space-y-3 border-t border-[var(--border-hairline)] pt-6">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Verwandte Entwicklungen
            </h2>
            <div className="space-y-2">
              {article.relatedDevelopments.map((rel, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 text-sm"
                >
                  {rel.articleSlug ? (
                    <Link
                      href={`/artikel/${rel.articleSlug}`}
                      className="font-medium hover:underline"
                    >
                      {rel.title}
                    </Link>
                  ) : (
                    <span className="font-medium">{rel.title}</span>
                  )}
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {rel.note}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Revision History */}
        {revisions.length > 0 && (
          <footer className="border-t border-[var(--border-hairline)] pt-4 text-xs text-[var(--text-muted)]">
            Version {revisions[0].version} · {revisions[0].changeNote} ·{" "}
            {formatGermanShortDateTime(revisions[0].createdAt)} Uhr
          </footer>
        )}
      </article>
    </AppShell>
  );
}
