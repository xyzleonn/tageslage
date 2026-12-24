"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { getBriefingStats, getLiveFeedStats } from "@/lib/feed-stats";
import { ALL_CATEGORIES, feedHref, type FeedView } from "@/lib/feed-view";
import { matchesUserInterest } from "@/lib/pipeline/classify";
import { cn } from "@/lib/utils";

export interface BriefingArticleCard {
  id: number;
  slug: string;
  headline: string;
  categorySlug: string;
  categoryName: string;
  summary: string;
  readingTimeMinutes: number;
  isUpdate: boolean;
  isDemo: boolean;
  publishedAtLabel: string;
  sourceCount: number;
  sourceNames: string[];
  isRead: boolean;
}

export interface LiveNewsCard {
  id: number;
  title: string;
  summary: string;
  categorySlug: string;
  categoryName: string;
  sourceName: string;
  sourceUrl: string;
  language: string;
  publishedAtLabel: string;
  publishedAtMs: number;
  isUpcoming?: boolean;
  relatedSources?: Array<{
    id: number;
    sourceName: string;
    title: string;
  }>;
}

export interface MonitoringStripItem {
  id: number;
  title: string;
  lastEventTitle: string | null;
  lastChangedLabel: string;
}

interface HeuteFeedProps {
  isGuest: boolean;
  preferredLanguage?: "all" | "de" | "en";
  dateLabel: string;
  greeting: string;
  morningTime: string;
  eveningTime: string;
  briefingDateLabel?: string | null;
  initialView?: FeedView;
  initialCategory?: string;
  isFallbackDate?: boolean;
  liveItems: LiveNewsCard[];
  morningBriefing: {
    id: number;
    isDemo: boolean;
    introSummary: string;
    articles: BriefingArticleCard[];
  } | null;
  eveningBriefing: {
    id: number;
    isDemo: boolean;
    introSummary: string;
    articles: BriefingArticleCard[];
  } | null;
  categories: Array<{ slug: string; name: string }>;
  monitoringItems: MonitoringStripItem[];
}

export function HeuteFeed({
  isGuest,
  preferredLanguage = "all",
  dateLabel,
  greeting,
  morningTime,
  eveningTime,
  briefingDateLabel = null,
  initialView = "live",
  initialCategory = ALL_CATEGORIES,
  isFallbackDate = false,
  liveItems,
  morningBriefing,
  eveningBriefing,
  categories,
  monitoringItems,
}: HeuteFeedProps) {
  const router = useRouter();
  const catScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [prevInitialView, setPrevInitialView] = useState<FeedView>(initialView);
  const [prevInitialCategory, setPrevInitialCategory] =
    useState<string>(initialCategory);
  const [view, setViewState] = useState<FeedView>(initialView);
  const [selectedCategory, setSelectedCategoryState] =
    useState<string>(initialCategory);

  // Sync local state when navigation changes the URL-derived initial props.
  // Adjusting state during render avoids extra effect commits and lint errors.
  if (initialView !== prevInitialView) {
    setPrevInitialView(initialView);
    setViewState(initialView);
  }
  if (initialCategory !== prevInitialCategory) {
    setPrevInitialCategory(initialCategory);
    setSelectedCategoryState(initialCategory);
  }

  // Mirror tab and category in the URL (replace, not push) so that returning
  // from an article — e.g. via the iOS back swipe — lands in the same place.
  const syncUrl = (update: { view?: FeedView; category?: string }) => {
    window.history.replaceState(
      window.history.state,
      "",
      feedHref(update, window.location.pathname, window.location.search),
    );
  };
  const setView = (next: FeedView) => {
    setViewState(next);
    syncUrl({ view: next });
  };
  const setSelectedCategory = (next: string) => {
    setSelectedCategoryState(next);
    syncUrl({ category: next });
  };
  const [visitorTopics, setVisitorTopics] = useState<
    Array<{ slug: string; name: string }>
  >([]);
  const [visitorLang, setVisitorLang] = useState<"all" | "de" | "en">("all");
  const [refreshing, setRefreshing] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  useEffect(() => {
    const el = catScrollRef.current;
    if (!el) return;
    const updateScrollState = () => {
      setCanScrollLeft(el.scrollLeft > 4);
      setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    updateScrollState();
    el.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);
    return () => {
      el.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
    };
  }, [categories]);

  useEffect(() => {
    if (!isGuest) return;
    try {
      const raw = localStorage.getItem("tageslage_visitor_topics");
      if (raw) {
        const parsed = JSON.parse(raw) as Array<{ slug: string; name: string }>;
        // localStorage is only readable after hydration, so this must run in an effect.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (Array.isArray(parsed)) setVisitorTopics(parsed);
      }
      const lang = localStorage.getItem("tageslage_visitor_lang");
      if (lang === "de" || lang === "en" || lang === "all") {
        setVisitorLang(lang);
      }
    } catch {
      // Ignore storage errors
    }
  }, [isGuest]);

  const activeBriefing =
    view === "morning" ? morningBriefing : view === "evening" ? eveningBriefing : null;

  const articles = useMemo(
    () => activeBriefing?.articles ?? [],
    [activeBriefing],
  );
  const filteredArticles = useMemo(() => {
    if (selectedCategory === "alle") return articles;
    return articles.filter((a) => a.categorySlug === selectedCategory);
  }, [articles, selectedCategory]);

  const visibleCategories = useMemo(() => {
    if (isGuest && visitorTopics.length > 0) {
      return visitorTopics;
    }
    return categories;
  }, [isGuest, visitorTopics, categories]);

  const filteredLiveItems = useMemo(() => {
    const activeLang = isGuest ? visitorLang : preferredLanguage;
    const selectedTopic =
      selectedCategory !== "alle"
        ? visibleCategories.find((c) => c.slug === selectedCategory) ?? {
            slug: selectedCategory,
            name: selectedCategory,
          }
        : null;

    return liveItems.filter((item) => {
      if (activeLang !== "all" && item.language !== activeLang) {
        return false;
      }
      if (
        selectedTopic &&
        !matchesUserInterest(item, selectedTopic)
      ) {
        return false;
      }
      if (selectedCategory === "alle") {
        const activeTopics = isGuest ? visitorTopics : categories;
        if (activeTopics.length > 0 && isGuest) {
          const matched = activeTopics.some((t) =>
            matchesUserInterest(item, t),
          );
          if (!matched) return false;
        }
      }
      return true;
    });
  }, [
    liveItems,
    selectedCategory,
    visibleCategories,
    categories,
    isGuest,
    visitorLang,
    preferredLanguage,
    visitorTopics,
  ]);

  const liveStats = useMemo(
    () => getLiveFeedStats(filteredLiveItems),
    [filteredLiveItems],
  );
  const { readCount, totalCount, updateCount, progressPct } =
    getBriefingStats(filteredArticles);

  const featured = filteredArticles[0] ?? null;
  const remaining = filteredArticles.slice(1);

  async function handleRefresh() {
    setRefreshing(true);
    setGenError(null);
    try {
      if (view === "live" || isGuest) {
        const res = await fetch("/api/live/refresh", { method: "POST" });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setGenError(data.error || "Aktualisierung fehlgeschlagen.");
          return;
        }
        router.refresh();
        return;
      }

      const res = await fetch("/api/briefings/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edition: view, force: true }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setGenError(data.error || "Generierung fehlgeschlagen.");
        return;
      }
      router.refresh();
    } catch {
      setGenError("Netzwerkfehler bei der Aktualisierung.");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Editorial Header */}
      <header className="space-y-5 border-b border-[var(--border-hairline)] pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {dateLabel}
            </p>
            <h1 className="mt-1 font-editorial text-3xl font-medium tracking-tight sm:text-4xl">
              {greeting}
            </h1>
          </div>

          {/* 24/7 Live / Morning / Evening Segmented Toggle */}
          <div
            role="tablist"
            aria-label="Nachrichten-Ansicht"
            className="grid w-full grid-cols-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 sm:inline-flex sm:w-auto sm:self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "live"}
              onClick={() => setView("live")}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3",
                view === "live"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-new)]" />
              <span>Live (24/7)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "morning"}
              onClick={() => setView("morning")}
              className={cn(
                "tabular-nums whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3",
                view === "morning"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              Morgen ({morningTime})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "evening"}
              onClick={() => setView("evening")}
              className={cn(
                "tabular-nums whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3",
                view === "evening"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              Abend ({eveningTime})
            </button>
          </div>
        </div>

        {/* Sub-bar: Status / Progress + Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {view === "live" ? (
            <p role="status" className="text-xs text-[var(--text-secondary)]">
              <span className="tabular-nums font-medium text-[var(--text-primary)]">
                {liveStats.itemCount} {liveStats.itemCount === 1 ? "Meldung" : "Meldungen"}
              </span>
              {liveStats.sourceCount > 0 && (
                <span className="tabular-nums">
                  {" "}· {liveStats.sourceCount} {liveStats.sourceCount === 1 ? "Quelle" : "Quellen"}
                </span>
              )}
              {liveStats.latestPublishedLabel && (
                <span className="tabular-nums">
                  {" "}· Zuletzt erschienen: {liveStats.latestPublishedLabel}
                </span>
              )}
            </p>
          ) : activeBriefing ? (
            <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              {!isGuest && totalCount > 0 && (
                <div
                  role="progressbar"
                  aria-label="Lesefortschritt für angezeigte Meldungen"
                  aria-valuemin={0}
                  aria-valuemax={totalCount}
                  aria-valuenow={readCount}
                  className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--bg-subtle)]"
                >
                  <div
                    className="h-full bg-[var(--accent-ink)] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}
              <p role="status" className="tabular-nums text-xs text-[var(--text-secondary)]">
                {isGuest || totalCount === 0
                  ? `${totalCount} ${totalCount === 1 ? "Meldung" : "Meldungen"}`
                  : `${readCount} von ${totalCount} gelesen`}
                {updateCount > 0 && (
                  <span>{" "}· {updateCount} {updateCount === 1 ? "Update" : "Updates"}</span>
                )}
              </p>
            </div>
          ) : null}

          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            aria-busy={refreshing}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
            />
            <span>
              {refreshing ? "Lade Quellen …" : "Jetzt aktualisieren"}
            </span>
          </button>
        </div>

        {genError && (
          <p role="alert" className="text-xs text-[var(--status-alert)]">{genError}</p>
        )}

        {/* Compact Mobile-Only Visitor Actions (Desktop already has sidebar buttons) */}
        {isGuest && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs text-[var(--text-secondary)] md:hidden">
            <span>Ohne Konto aktiv</span>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                href="/willkommen"
                className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-medium text-[var(--text-primary)]"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>Themen</span>
              </Link>
              <Link
                href="/konto"
                className="rounded bg-[var(--accent-ink)] px-2.5 py-1 font-medium text-[var(--accent-ink-fg)]"
              >
                Sync-Token
              </Link>
            </div>
          </div>
        )}

        {/* Fallback Date Notice (e.g. after midnight before morning briefing) */}
        {view !== "live" && isFallbackDate && briefingDateLabel && activeBriefing && (
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            Aktuellste verfügbare Ausgabe vom {briefingDateLabel} · Das heutige{" "}
            {view === "morning" ? "Morgen" : "Abend"}-Briefing erscheint planmäßig um{" "}
            {view === "morning" ? morningTime : eveningTime} Uhr.
          </p>
        )}

        {/* Demo / Preview Banner for Briefings */}
        {view !== "live" && activeBriefing?.isDemo && (
          <div className="flex items-start gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)]">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-update)]" />
            <span>
              <strong className="font-medium text-[var(--text-primary)]">
                Vorschau-Ausgabe:
              </strong>{" "}
              Für dieses Tages-Briefing liegt noch keine Live-Ausgabe vor. Im
              Tab <strong className="text-[var(--text-primary)]">Live (24/7)</strong>{" "}
              siehst du jederzeit die aktuellen Meldungen direkt aus den Quellen.
            </span>
          </div>
        )}
      </header>

      {/* Horizontal Category Filter Strip with scroll controls and edge fade */}
      <div className="relative border-b border-[var(--border-hairline)]">
        {canScrollLeft && (
          <button
            type="button"
            aria-label="Kategorien nach links scrollen"
            onClick={() =>
              catScrollRef.current?.scrollBy({ left: -220, behavior: "smooth" })
            }
            className="absolute left-0 top-0 z-10 hidden h-7 w-7 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-page)]/95 text-[var(--text-secondary)] shadow-xs hover:text-[var(--text-primary)] md:inline-flex"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        )}
        <div
          ref={catScrollRef}
          className={cn(
            "no-scrollbar flex items-center gap-5 overflow-x-auto pb-2.5 pr-10",
            canScrollLeft && "md:pl-9",
          )}
        >
        <button
          type="button"
          onClick={() => setSelectedCategory("alle")}
          className={cn(
            "shrink-0 pb-1 text-xs font-medium transition-colors border-b-2",
            selectedCategory === "alle"
              ? "border-[var(--text-primary)] text-[var(--text-primary)]"
              : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]",
          )}
        >
          Alle Themen
        </button>
        {visibleCategories.map((cat) => (
          <button
            key={cat.slug}
            type="button"
            onClick={() => setSelectedCategory(cat.slug)}
            className={cn(
              "shrink-0 pb-1 text-xs font-medium transition-colors border-b-2",
              selectedCategory === cat.slug
                ? "border-[var(--text-primary)] text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]",
            )}
          >
            {cat.name}
          </button>
        ))}
        </div>
        {canScrollRight && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-[var(--bg-page)] via-[var(--bg-page)]/80 to-transparent"
            />
            <button
              type="button"
              aria-label="Weitere Kategorien anzeigen"
              onClick={() =>
                catScrollRef.current?.scrollBy({ left: 220, behavior: "smooth" })
              }
              className="absolute right-0 top-0 z-10 hidden h-7 w-7 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-page)]/95 text-[var(--text-secondary)] shadow-xs hover:text-[var(--text-primary)] md:inline-flex"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>

      {/* VIEW 1: 24/7 LIVE STREAM */}
      {view === "live" && (
        <>
          {filteredLiveItems.length === 0 ? (
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
              <p className="font-editorial text-xl font-medium">
                Keine passenden Live-Meldungen gefunden
              </p>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Klicke oben auf „Jetzt aktualisieren“, um aktuelle RSS-Feeds abzurufen, oder passe deinen Themen-Filter an.
              </p>
            </section>
          ) : (
            <section
              aria-label="24/7 Live-Nachrichtenstrom"
              className="divide-y divide-[var(--border-hairline)]"
            >
              {filteredLiveItems.map((item, idx) => (
                <article
                  key={item.id}
                  className={cn("py-5 first:pt-0", idx === 0 && "pb-7")}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">
                      {item.categoryName}
                    </span>
                    <span className="tabular-nums">{item.publishedAtLabel}</span>
                    {item.isUpcoming && (
                      <span className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-update)]">
                        Termin
                      </span>
                    )}
                    <span className="font-medium text-[var(--text-primary)]">
                      Quelle: {item.sourceName}
                    </span>
                    {item.relatedSources && item.relatedSources.length > 0 && (
                      <span className="tabular-nums rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        + {item.relatedSources.length}{" "}
                        {item.relatedSources.length === 1
                          ? "weitere Quelle"
                          : "weitere Quellen"}
                      </span>
                    )}
                  </div>

                  <Link
                    href={`/meldung/${item.id}`}
                    className="group mt-2 block"
                  >
                    <h2
                      className={cn(
                        "font-editorial font-medium leading-snug tracking-tight group-hover:underline decoration-1 underline-offset-4",
                        idx === 0 ? "text-2xl sm:text-3xl" : "text-xl",
                      )}
                    >
                      {item.title}
                    </h2>
                    {item.summary && (
                      <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                        {item.summary}
                      </p>
                    )}
                  </Link>
                </article>
              ))}
            </section>
          )}
        </>
      )}

      {/* VIEW 2 & 3: MORNING / EVENING BRIEFINGS */}
      {view !== "live" && (
        <>
          {!featured ? (
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
              <p className="font-editorial text-xl font-medium">
                {activeBriefing
                  ? "Keine Meldungen in dieser Kategorie"
                  : `Noch kein ${view === "morning" ? "Morgen" : "Abend"}-Briefing für heute`}
              </p>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                {activeBriefing
                  ? "Wähle oben eine andere Kategorie oder wechsle zu „Alle Themen“."
                  : view === "morning"
                    ? `Das Morgen-Briefing erscheint planmäßig um ${morningTime} Uhr. Im Tab „Live (24/7)“ laufen alle Meldungen rund um die Uhr.`
                    : `Das Abend-Briefing erscheint planmäßig um ${eveningTime} Uhr. Im Tab „Live (24/7)“ laufen alle Meldungen rund um die Uhr.`}
              </p>
            </section>
          ) : (
            <>
              {/* Featured Top Story */}
              <article className="border-b border-[var(--border-hairline)] pb-8">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="font-medium text-[var(--text-primary)]">
                    {featured.categoryName}
                  </span>
                  <span>·</span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 font-medium",
                      featured.isUpdate
                        ? "text-[var(--status-update)]"
                        : "text-[var(--status-new)]",
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    {featured.isUpdate ? "Update" : "Neu"}
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">
                    {featured.readingTimeMinutes} Min. Lesezeit
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">{featured.publishedAtLabel}</span>
                  <span>·</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    Quellen:{" "}
                    {featured.sourceNames.length > 0
                      ? featured.sourceNames.join(", ")
                      : `${featured.sourceCount} verifiziert`}
                  </span>
                  {featured.isRead && (
                    <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                      · <CheckCircle2 className="h-3 w-3" /> Gelesen
                    </span>
                  )}
                </div>

                <Link
                  href={`/artikel/${featured.slug}`}
                  className="group block mt-3"
                >
                  <h2 className="font-editorial text-2xl font-medium leading-[1.2] tracking-tight group-hover:underline decoration-1 underline-offset-4 sm:text-3xl">
                    {featured.headline}
                  </h2>
                  <p className="mt-3 text-[15px] leading-relaxed text-[var(--text-secondary)]">
                    {featured.summary}
                  </p>
                </Link>
              </article>

              {/* Remaining Briefing Articles */}
              {remaining.length > 0 && (
                <section
                  aria-label="Weitere Meldungen"
                  className="divide-y divide-[var(--border-hairline)]"
                >
                  {remaining.map((article) => (
                    <article key={article.id} className="py-5 first:pt-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <span className="font-medium text-[var(--text-primary)]">
                          {article.categoryName}
                        </span>
                        <span>·</span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 font-medium",
                            article.isUpdate
                              ? "text-[var(--status-update)]"
                              : "text-[var(--status-new)]",
                          )}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          {article.isUpdate ? "Update" : "Neu"}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {article.readingTimeMinutes} Min. Lesezeit
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {article.publishedAtLabel}
                        </span>
                        <span>·</span>
                        <span className="font-medium text-[var(--text-primary)]">
                          Quellen:{" "}
                          {article.sourceNames.length > 0
                            ? article.sourceNames.join(", ")
                            : `${article.sourceCount} verifiziert`}
                        </span>
                        {article.isRead && (
                          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                            · <CheckCircle2 className="h-3 w-3" /> Gelesen
                          </span>
                        )}
                      </div>

                      <Link
                        href={`/artikel/${article.slug}`}
                        className="group mt-2 block"
                      >
                        <h3 className="font-editorial text-xl font-medium leading-snug tracking-tight group-hover:underline decoration-1 underline-offset-4">
                          {article.headline}
                        </h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                          {article.summary}
                        </p>
                      </Link>
                    </article>
                  ))}
                </section>
              )}
            </>
          )}
        </>
      )}

      {/* Latest Monitored Developments Strip */}
      {monitoringItems.length > 0 && (
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Aktives Themen-Monitoring
            </h2>
            <Link
              href="/monitoring"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span>Alle Themen</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="mt-3 divide-y divide-[var(--border-hairline)]">
            {monitoringItems.map((item) => (
              <Link
                key={item.id}
                href={`/monitoring/${item.id}`}
                className="flex flex-col gap-1 py-3 first:pt-1 last:pb-0 hover:opacity-80 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {item.title}
                  </p>
                  {item.lastEventTitle && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {item.lastEventTitle}
                    </p>
                  )}
                </div>
                <span className="tabular-nums shrink-0 text-xs text-[var(--text-muted)]">
                  {item.lastChangedLabel}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
