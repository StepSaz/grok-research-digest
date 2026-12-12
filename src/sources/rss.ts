import dns from "node:dns/promises";
import { canonicalizeUrl, hashString } from "../providers/grok.js";
import type { DateWindow, SourceItem } from "../pipeline/types.js";

export interface RssFeedConfig {
  id: string;
  name: string;
  url: string;
  tags?: string[];
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export interface FetchRssOptions {
  feeds: RssFeedConfig[];
  window: DateWindow;
  fetchImpl?: typeof fetch;
  maxItemsPerFeed?: number;
  maxRedirects?: number;
  /** Injectable DNS lookup for SSRF tests. */
  dnsLookup?: DnsLookupFn;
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

export function isBlockedIpAddress(address: string): boolean {
  const value = address.toLowerCase().trim();

  if (value.includes(":")) {
    const normalized = value.replace(/^\[|\]$/g, "");
    if (normalized === "::1") return true;
    if (normalized.startsWith("fe80:")) return true; // link-local
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice("::ffff:".length);
      return isBlockedIpAddress(mapped);
    }
    // IPv6 loopback / unspecified
    if (normalized === "::" || normalized === "0:0:0:0:0:0:0:0" || normalized === "0:0:0:0:0:0:0:1") {
      return true;
    }
    return false;
  }

  const parts = value.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // "this" network
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function assertPublicHttpUrl(urlString: string): URL {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    throw new Error(`Invalid URL: ${urlString}`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Refusing non-http(s) URL: ${urlString}`);
  }

  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error(`Refusing loopback/private host: ${host}`);
  }

  if (!host.includes(":") && /^\d+\.\d+\.\d+\.\d+$/.test(host) && isBlockedIpAddress(host)) {
    throw new Error(`Refusing private IPv4 host: ${host}`);
  }

  if (host.includes(":")) {
    const normalized = host.replace(/^\[|\]$/g, "");
    if (isBlockedIpAddress(normalized)) {
      throw new Error(`Refusing private IPv6 host: ${host}`);
    }
  }

  return url;
}

export async function assertResolvedPublicHttpUrl(
  urlString: string,
  dnsLookup: DnsLookupFn = dns.lookup as DnsLookupFn,
): Promise<URL> {
  const url = assertPublicHttpUrl(urlString);
  const records = await dnsLookup(url.hostname, { all: true });
  if (!records.length) {
    throw new Error(`DNS lookup returned no addresses for ${url.hostname}`);
  }
  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new Error(
        `Refusing host ${url.hostname} resolving to blocked address ${record.address}`,
      );
    }
  }
  return url;
}

async function fetchWithRedirectGuards(
  initialUrl: string,
  fetchImpl: typeof fetch,
  maxRedirects: number,
  dnsLookup: DnsLookupFn,
): Promise<Response> {
  let current = (await assertResolvedPublicHttpUrl(initialUrl, dnsLookup)).toString();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await assertResolvedPublicHttpUrl(current, dnsLookup);
    const response = await fetchImpl(current, {
      redirect: "manual",
      headers: {
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
        "User-Agent":
          "grok-research-digest/0.1 (+https://github.com/StepSaz/grok-research-digest)",
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error(`Redirect without Location from ${current}`);
      }
      current = new URL(location, current).toString();
      continue;
    }

    return response;
  }

  throw new Error(`Too many redirects while fetching ${initialUrl}`);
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
  const maxRedirects = options.maxRedirects ?? 3;
  const dnsLookup = options.dnsLookup ?? (dns.lookup as DnsLookupFn);
  const collected: SourceItem[] = [];

  for (const feed of options.feeds) {
    try {
      await assertResolvedPublicHttpUrl(feed.url, dnsLookup);
      const response = await fetchWithRedirectGuards(
        feed.url,
        fetchImpl,
        maxRedirects,
        dnsLookup,
      );
      if (!response.ok) continue;
      const xml = await response.text();
      const parsed = parseRssOrAtom(xml, feed, options.window).slice(0, maxItemsPerFeed);
      collected.push(...parsed);
    } catch {
      // Skip unreachable or unsafe feeds; gather continues with remaining sources.
    }
  }

  return collected;
}
