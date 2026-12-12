import { MOCK_SOURCE_ITEMS } from "../fixtures/mock-sources.js";
import {
  buildSearchOptions,
  canonicalizeUrl,
  type GrokProvider,
} from "../providers/grok.js";
import { fetchHnItems } from "../sources/hn.js";
import { fetchRssItems } from "../sources/rss.js";
import { exclusiveToDateString, toDateString } from "../util/time.js";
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

export interface GatherResult {
  items: SourceItem[];
  warnings: string[];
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

  return [...byUrl.values()].sort((a, b) => {
    if (a.dateUnknown && !b.dateUnknown) return 1;
    if (!a.dateUnknown && b.dateUnknown) return -1;
    const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    return bTime - aTime;
  });
}

function settledItems(
  label: string,
  result: PromiseSettledResult<SourceItem[]>,
  warnings: string[],
): SourceItem[] {
  if (result.status === "fulfilled") return result.value;
  const message = result.reason instanceof Error ? result.reason.message : String(result.reason);
  warnings.push(`${label} failed: ${message}`);
  return [];
}

export async function gatherSources(options: GatherOptions): Promise<GatherResult> {
  if (options.mock) {
    const filtered = MOCK_SOURCE_ITEMS.filter((item) => {
      if (item.dateUnknown) return true;
      const published = new Date(item.publishedAt);
      return published >= new Date("2026-01-01T00:00:00.000Z");
    });
    return {
      items: dedupeSourceItems(filtered).slice(0, options.config.limits.maxGatherItems),
      warnings: [],
    };
  }

  const warnings: string[] = [];
  const settled = await Promise.allSettled([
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

  const rssItems = settledItems("RSS", settled[0]!, warnings);
  const hnItems = settledItems("Hacker News", settled[1]!, warnings);
  const liveItems = settledItems("Grok live search", settled[2]!, warnings);

  return {
    items: dedupeSourceItems([...rssItems, ...hnItems, ...liveItems]).slice(
      0,
      options.config.limits.maxGatherItems,
    ),
    warnings,
  };
}

async function gatherLiveSearch(options: GatherOptions): Promise<SourceItem[]> {
  if (options.config.search.mode === "off") return [];

  const search = buildSearchOptions({
    mode: options.config.search.mode,
    sources: options.config.search.sources,
    fromDate: toDateString(options.window.since),
    // x_search to_date is exclusive — use tomorrow UTC so today's posts are included.
    toDate: exclusiveToDateString(options.window.until),
    maxSearchResults: options.config.search.maxSearchResults,
    returnCitations: options.config.search.returnCitations,
  });

  const result = await options.provider.liveSearch({
    model: options.config.models.search,
    query: options.topic,
    search,
    temperature: options.config.temperature.search,
  });

  return result.items.filter((item) => {
    if (item.dateUnknown || !item.publishedAt) return true;
    const published = new Date(item.publishedAt);
    if (Number.isNaN(published.getTime())) return true;
    return published >= options.window.since && published <= options.window.until;
  });
}
