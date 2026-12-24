export type FeedView = "live" | "morning" | "evening";

/**
 * Value of the `ansicht` query param on the start page. Keeping the active tab
 * in the URL lets back navigation (e.g. the iOS back swipe) restore it.
 */
const PARAM_VALUE: Record<FeedView, string> = {
  live: "live",
  morning: "morgen",
  evening: "abend",
};

export function parseFeedView(value: unknown): FeedView {
  if (value === PARAM_VALUE.morning) return "morning";
  if (value === PARAM_VALUE.evening) return "evening";
  return "live";
}

/** Map a briefing edition to its feed view; anything else falls back to live. */
export function feedViewForEdition(edition: string | null | undefined): FeedView {
  return edition === "morning" || edition === "evening" ? edition : "live";
}

export const ALL_CATEGORIES = "alle";

/**
 * Value of the `kategorie` query param: a category slug, or "alle" when the
 * param is missing, repeated or implausibly long. Unknown slugs are harmless:
 * the feed treats them like a search term.
 */
export function parseFeedCategory(value: unknown): string {
  if (typeof value !== "string") return ALL_CATEGORIES;
  const slug = value.trim();
  return slug.length > 0 && slug.length <= 120 ? slug : ALL_CATEGORIES;
}

/**
 * Build the start-page URL with the given view and/or category, keeping any
 * other query params. Defaults (live, alle) are left out of the URL.
 */
export function feedHref(
  update: { view?: FeedView; category?: string },
  pathname = "/",
  search = "",
): string {
  const params = new URLSearchParams(search);
  if (update.view !== undefined) {
    if (update.view === "live") params.delete("ansicht");
    else params.set("ansicht", PARAM_VALUE[update.view]);
  }
  if (update.category !== undefined) {
    if (update.category === ALL_CATEGORIES) params.delete("kategorie");
    else params.set("kategorie", update.category);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Build the start-page URL for a view, keeping any other query params. */
export function feedViewHref(view: FeedView, pathname = "/", search = ""): string {
  return feedHref({ view }, pathname, search);
}
