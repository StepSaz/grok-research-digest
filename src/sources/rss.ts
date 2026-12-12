import { canonicalizeUrl, hashString } from "../providers/grok.js";
import type { DateWindow, SourceItem } from "../pipeline/types.js";

export interface RssFeedConfig {
  id: string;
  name: string;
  url: string;
  tags?: string[];
}

export interface FetchRssOptions {
  feeds: RssFeedConfig[];
  window: DateWindow;
  fetchImpl?: typeof fetch;
  maxItemsPerFeed?: number;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

function tagValue(block: string, tag: string): string | undefined {
  const cdata = new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>`, "i").exec(
    block,
  );
  if (cdata?.[1]) return decodeXmlEntities(cdata[1]);

  const plain = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i").exec(block);
  if (plain?.[1]) return decodeXmlEntities(plain[1]);
  return undefined;
}

function linkValue(block: string): string | undefined {
  const href = /<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
  if (href?.[1]) return decodeXmlEntities(href[1]);
  return tagValue(block, "link") ?? tagValue(block, "guid");
}

function parseDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date;
}

export function parseRssOrAtom(xml: string, feed: RssFeedConfig, window: DateWindow): SourceItem[] {
  const items: SourceItem[] = [];
  const entryRegex = /<(item|entry)\b[\s\S]*?<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[0] ?? "";
    const title = tagValue(block, "title");
    const url = linkValue(block);
    const published =
      parseDate(tagValue(block, "pubDate")) ??
      parseDate(tagValue(block, "published")) ??
      parseDate(tagValue(block, "updated")) ??
      parseDate(tagValue(block, "dc:date"));

    if (!title || !url || !published) continue;
    if (published < window.since || published > window.until) continue;

    const canonicalUrl = canonicalizeUrl(url);
    const summary =
      tagValue(block, "description") ??
      tagValue(block, "summary") ??
      tagValue(block, "content") ??
      undefined;

    items.push({
      id: `rss-${feed.id}-${hashString(canonicalUrl)}`,
      title,
      url,
      canonicalUrl,
      publishedAt: published.toISOString(),
      summary: summary?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500),
      sourceName: feed.name,
      kind: "rss",
      tags: feed.tags,
    });
  }

  return items;
}

export async function fetchRssItems(options: FetchRssOptions): Promise<SourceItem[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxItemsPerFeed = options.maxItemsPerFeed ?? 20;
  const collected: SourceItem[] = [];

  for (const feed of options.feeds) {
    try {
      const response = await fetchImpl(feed.url, {
        headers: {
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
          "User-Agent": "grok-research-digest/0.1 (+https://github.com/StepSaz/grok-research-digest)",
        },
      });
      if (!response.ok) continue;
      const xml = await response.text();
      const parsed = parseRssOrAtom(xml, feed, options.window).slice(0, maxItemsPerFeed);
      collected.push(...parsed);
    } catch {
      // Skip unreachable feeds; gather continues with remaining sources.
    }
  }

  return collected;
}
