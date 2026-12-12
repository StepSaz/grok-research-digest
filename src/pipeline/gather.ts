import { MOCK_SOURCE_ITEMS } from "../fixtures/mock-sources.js";
import {
  buildSearchParameters,
  canonicalizeUrl,
  type GrokProvider,
} from "../providers/grok.js";
import { fetchHnItems } from "../sources/hn.js";
import { fetchRssItems } from "../sources/rss.js";
import { toDateString } from "../util/time.js";
import type {
  DateWindow,
  PipelineConfig,
  SourceItem,
  SourcesConfig,
} from "./types.js";

export interface GatherOptions {
  topic: string;
  window: DateWindow;
  config: PipelineConfig;
  sources: SourcesConfig;
  provider: GrokProvider;
  mock?: boolean;
  fetchImpl?: typeof fetch;
}

export function dedupeSourceItems(items: SourceItem[]): SourceItem[] {
  const byUrl = new Map<string, SourceItem>();

  for (const item of items) {
    const key = canonicalizeUrl(item.canonicalUrl || item.url);
    const existing = byUrl.get(key);
    if (!existing) {
      byUrl.set(key, { ...item, canonicalUrl: key });
      continue;
    }

    const existingScore = existing.score ?? 0;
    const nextScore = item.score ?? 0;
    if (nextScore > existingScore) {
      byUrl.set(key, {
        ...item,
        canonicalUrl: key,
        tags: [...new Set([...(existing.tags ?? []), ...(item.tags ?? [])])],
      });
    } else {
      existing.tags = [...new Set([...(existing.tags ?? []), ...(item.tags ?? [])])];
    }
  }

  return [...byUrl.values()].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
  );
}

export async function gatherSources(options: GatherOptions): Promise<SourceItem[]> {
  if (options.mock) {
    const filtered = MOCK_SOURCE_ITEMS.filter((item) => {
      const published = new Date(item.publishedAt);
      // In mock mode, ignore the live clock so fixtures remain stable in CI.
      return published >= new Date("2026-01-01T00:00:00.000Z");
    });
    return dedupeSourceItems(filtered).slice(0, options.config.limits.maxGatherItems);
  }

  const [rssItems, hnItems, liveItems] = await Promise.all([
    fetchRssItems({
      feeds: options.sources.rss,
      window: options.window,
      fetchImpl: options.fetchImpl,
    }),
    fetchHnItems({
      queries: options.sources.hnQueries,
      window: options.window,
      minPoints: options.config.hn.minPoints,
      hitsPerPage: options.config.hn.hitsPerPage,
      fetchImpl: options.fetchImpl,
    }),
    gatherLiveSearch(options),
  ]);

  return dedupeSourceItems([...rssItems, ...hnItems, ...liveItems]).slice(
    0,
    options.config.limits.maxGatherItems,
  );
}

async function gatherLiveSearch(options: GatherOptions): Promise<SourceItem[]> {
  if (options.config.search.mode === "off") return [];

  const search = buildSearchParameters({
    mode: options.config.search.mode,
    sources: options.config.search.sources,
    fromDate: toDateString(options.window.since),
    toDate: toDateString(options.window.until),
    maxSearchResults: options.config.search.maxSearchResults,
    returnCitations: options.config.search.returnCitations,
  });

  const result = await options.provider.liveSearch({
    model: options.config.models.search,
    query: options.topic,
    search,
    temperature: options.config.temperature.search,
    fallbackPublishedAt: options.window.until.toISOString(),
  });

  return result.items.filter((item) => {
    const published = new Date(item.publishedAt);
    if (Number.isNaN(published.getTime())) return false;
    return published >= options.window.since && published <= options.window.until;
  });
}
