import { canonicalizeUrl, hashString } from "../providers/grok.js";
import type { DateWindow, SourceItem } from "../pipeline/types.js";

export interface HnQueryConfig {
  id: string;
  query: string;
  tags?: string[];
}

export interface FetchHnOptions {
  queries: HnQueryConfig[];
  window: DateWindow;
  minPoints?: number;
  hitsPerPage?: number;
  fetchImpl?: typeof fetch;
}

interface AlgoliaHit {
  objectID: string;
  title?: string;
  story_title?: string;
  url?: string;
  story_url?: string;
  created_at?: string;
  created_at_i?: number;
  points?: number;
  author?: string;
}

interface AlgoliaResponse {
  hits?: AlgoliaHit[];
}

export function parseHnHits(
  hits: AlgoliaHit[],
  query: HnQueryConfig,
  window: DateWindow,
  minPoints: number,
): SourceItem[] {
  const items: SourceItem[] = [];

  for (const hit of hits) {
    const title = hit.title ?? hit.story_title;
    const url = hit.url ?? hit.story_url ?? `https://news.ycombinator.com/item?id=${hit.objectID}`;
    const points = hit.points ?? 0;
    if (!title || points < minPoints) continue;

    const published = hit.created_at
      ? new Date(hit.created_at)
      : hit.created_at_i
        ? new Date(hit.created_at_i * 1000)
        : undefined;
    if (!published || Number.isNaN(published.getTime())) continue;
    if (published < window.since || published > window.until) continue;

    const canonicalUrl = canonicalizeUrl(url);
    items.push({
      id: `hn-${query.id}-${hit.objectID}`,
      title,
      url,
      canonicalUrl,
      publishedAt: published.toISOString(),
      summary: `${points} points on Hacker News` + (hit.author ? ` by ${hit.author}` : ""),
      sourceName: "Hacker News",
      kind: "hn",
      score: points,
      tags: query.tags,
    });
  }

  return items;
}

export async function fetchHnItems(options: FetchHnOptions): Promise<SourceItem[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const minPoints = options.minPoints ?? 50;
  const hitsPerPage = options.hitsPerPage ?? 20;
  const numericFilters = [
    `created_at_i>${Math.floor(options.window.since.getTime() / 1000)}`,
    `created_at_i<${Math.floor(options.window.until.getTime() / 1000)}`,
    `points>=${minPoints}`,
  ].join(",");

  const collected: SourceItem[] = [];

  for (const query of options.queries) {
    try {
      const url = new URL("https://hn.algolia.com/api/v1/search");
      url.searchParams.set("query", query.query);
      url.searchParams.set("tags", "story");
      url.searchParams.set("hitsPerPage", String(hitsPerPage));
      url.searchParams.set("numericFilters", numericFilters);

      const response = await fetchImpl(url.toString(), {
        headers: {
          Accept: "application/json",
          "User-Agent": "grok-research-digest/0.1 (+https://github.com/StepSaz/grok-research-digest)",
        },
      });
      if (!response.ok) continue;
      const payload = (await response.json()) as AlgoliaResponse;
      collected.push(...parseHnHits(payload.hits ?? [], query, options.window, minPoints));
    } catch {
      // Skip failed queries.
    }
  }

  // Stable uniqueness by HN object / URL
  const seen = new Set<string>();
  return collected.filter((item) => {
    const key = item.canonicalUrl || item.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildHnItemId(queryId: string, objectId: string): string {
  return `hn-${queryId}-${objectId}-${hashString(objectId)}`;
}
