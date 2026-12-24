export function getLiveFeedStats(
  items: ReadonlyArray<{
    sourceName: string;
    publishedAtMs: number;
    publishedAtLabel: string;
    isUpcoming?: boolean;
    relatedSources?: ReadonlyArray<{ sourceName: string }>;
  }>,
) {
  const sources = new Set<string>();
  let latestPublished: (typeof items)[number] | undefined;
  const addSource = (name: string) => {
    const key = name.trim().toLowerCase();
    // The server uses this generic display label if the source is unknown.
    if (key && key !== "quelle") sources.add(key);
  };

  for (const item of items) {
    addSource(item.sourceName);
    for (const related of item.relatedSources ?? []) addSource(related.sourceName);
    if (
      !item.isUpcoming &&
      Number.isFinite(item.publishedAtMs) &&
      (!latestPublished || item.publishedAtMs > latestPublished.publishedAtMs)
    ) {
      latestPublished = item;
    }
  }

  return {
    itemCount: items.length,
    sourceCount: sources.size,
    latestPublishedLabel: latestPublished?.publishedAtLabel ?? null,
  };
}

export function getBriefingStats(
  articles: ReadonlyArray<{ isRead: boolean; isUpdate: boolean }>,
) {
  let readCount = 0;
  let updateCount = 0;
  for (const article of articles) {
    if (article.isRead) readCount++;
    if (article.isUpdate) updateCount++;
  }
  return {
    totalCount: articles.length,
    readCount,
    updateCount,
    progressPct: articles.length ? (readCount / articles.length) * 100 : 0,
  };
}
