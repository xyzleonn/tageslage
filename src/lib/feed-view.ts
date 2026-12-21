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

/** Build the start-page URL for a view, keeping any other query params. */
export function feedViewHref(view: FeedView, pathname = "/", search = ""): string {
  const params = new URLSearchParams(search);
  if (view === "live") params.delete("ansicht");
  else params.set("ansicht", PARAM_VALUE[view]);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
