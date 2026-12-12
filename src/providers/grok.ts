import type { SourceItem } from "../pipeline/types.js";

export const DEFAULT_XAI_BASE_URL = "https://api.x.ai/v1";

/** Internal search options. Never serialized as deprecated `search_parameters`. */
export interface SearchOptions {
  mode?: "auto" | "on" | "off";
  sources?: Array<{ type: "web" | "x" | "news" }>;
  from_date?: string;
  to_date?: string;
  max_search_results?: number;
  return_citations?: boolean;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatOptions {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  json?: boolean;
  maxRetries?: number;
}

export interface LiveSearchOptions {
  model: string;
  query: string;
  search: SearchOptions;
  temperature?: number;
  maxRetries?: number;
}

export interface GrokChatResponse {
  content: string;
  model: string;
  citations?: string[];
  raw?: unknown;
}

export interface GrokProvider {
  chat(options: ChatOptions): Promise<GrokChatResponse>;
  liveSearch(options: LiveSearchOptions): Promise<{
    content: string;
    items: SourceItem[];
    citations: string[];
    raw?: unknown;
  }>;
}

export interface GrokClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function buildSearchOptions(input: {
  mode?: "auto" | "on" | "off";
  sources?: Array<"web" | "x" | "news">;
  fromDate?: string;
  toDate?: string;
  maxSearchResults?: number;
  returnCitations?: boolean;
}): SearchOptions {
  return {
    mode: input.mode ?? "auto",
    sources: (input.sources ?? ["web", "x"]).map((type) => ({ type })),
    from_date: input.fromDate,
    to_date: input.toDate,
    max_search_results: input.maxSearchResults ?? 10,
    return_citations: input.returnCitations ?? true,
  };
}

/** @deprecated Use buildSearchOptions. Kept as an alias for older call sites/tests. */
export const buildSearchParameters = buildSearchOptions;

/**
 * Maps search options into current xAI Responses agent tools.
 * Never emits the removed `search_parameters` field.
 */
export function searchOptionsToTools(search: SearchOptions): Array<Record<string, unknown>> {
  const tools: Array<Record<string, unknown>> = [];
  const types = new Set((search.sources ?? [{ type: "web" }, { type: "x" }]).map((s) => s.type));

  if (types.has("web") || types.has("news")) {
    tools.push({ type: "web_search" });
  }

  if (types.has("x")) {
    const xTool: Record<string, unknown> = { type: "x_search" };
    if (search.from_date) xTool.from_date = search.from_date;
    if (search.to_date) xTool.to_date = search.to_date;
    tools.push(xTool);
  }

  return tools;
}

/** @deprecated Use searchOptionsToTools. */
export const searchParametersToTools = searchOptionsToTools;

export function buildChatCompletionsBody(options: ChatOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: options.model,
    messages: options.messages,
    temperature: options.temperature ?? 0.2,
  };

  if (options.json) {
    body.response_format = { type: "json_object" };
  }

  return body;
}

export function buildResponsesBody(options: LiveSearchOptions): Record<string, unknown> {
  return {
    model: options.model,
    input: [
      {
        role: "user",
        content: options.query,
      },
    ],
    temperature: options.temperature ?? 0.2,
    tools: searchOptionsToTools(options.search),
  };
}

function extractTextFromResponses(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const data = payload as Record<string, unknown>;

  if (typeof data.output_text === "string") return data.output_text;

  const output = data.output;
  if (Array.isArray(output)) {
    const parts: string[] = [];
    for (const item of output) {
      if (!item || typeof item !== "object") continue;
      const content = (item as { content?: unknown }).content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (
          block &&
          typeof block === "object" &&
          "text" in block &&
          typeof (block as { text: unknown }).text === "string"
        ) {
          parts.push((block as { text: string }).text);
        }
      }
    }
    if (parts.length > 0) return parts.join("\n");
  }

  return "";
}

export function extractUrlCitationsFromPayload(payload: unknown): Array<{
  url: string;
  title?: string;
}> {
  const found: Array<{ url: string; title?: string }> = [];
  const seen = new Set<string>();

  const visit = (node: unknown): void => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node !== "object") return;

    const obj = node as Record<string, unknown>;
    const type = typeof obj.type === "string" ? obj.type : "";
    const url =
      typeof obj.url === "string"
        ? obj.url
        : typeof obj.uri === "string"
          ? obj.uri
          : undefined;

    if (
      url &&
      (type === "url_citation" ||
        type === "citation" ||
        obj.annotations !== undefined ||
        "start_index" in obj ||
        "end_index" in obj)
    ) {
      const canonical = canonicalizeUrl(url);
      if (!seen.has(canonical)) {
        seen.add(canonical);
        found.push({
          url,
          title: typeof obj.title === "string" ? obj.title : undefined,
        });
      }
    }

    if (Array.isArray(obj.annotations)) visit(obj.annotations);
    if (Array.isArray(obj.citations)) {
      for (const citation of obj.citations) {
        if (typeof citation === "string") {
          const canonical = canonicalizeUrl(citation);
          if (!seen.has(canonical)) {
            seen.add(canonical);
            found.push({ url: citation });
          }
        } else {
          visit(citation);
        }
      }
    }
    if (Array.isArray(obj.output)) visit(obj.output);
    if (Array.isArray(obj.content)) visit(obj.content);
  };

  visit(payload);
  return found;
}

function extractCitations(payload: unknown): string[] {
  return extractUrlCitationsFromPayload(payload).map((item) => item.url);
}

export function parsePublishedAt(value: string | undefined): {
  publishedAt: string;
  dateUnknown: boolean;
} {
  if (value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return { publishedAt: parsed.toISOString(), dateUnknown: false };
    }
  }
  return { publishedAt: "", dateUnknown: true };
}

export function parseSearchItems(
  content: string,
  citations: Array<string | { url: string; title?: string }>,
  payload?: unknown,
): SourceItem[] {
  const items: SourceItem[] = [];
  const verifiedFromPayload = extractUrlCitationsFromPayload(payload);
  const citationList = citations.map((entry) =>
    typeof entry === "string" ? { url: entry } : entry,
  );

  // Only accept URLs evidenced by Responses annotations / url_citation or
  // explicit top-level citations. Never trust freeform model text alone.
  const verifiedEntries =
    verifiedFromPayload.length > 0 ? verifiedFromPayload : citationList;
  const verifiedUrls = new Set(
    verifiedEntries.map((entry) => canonicalizeUrl(entry.url)),
  );

  if (verifiedUrls.size === 0) {
    return [];
  }

  const titleByUrl = new Map(
    verifiedEntries
      .filter((entry) => entry.title)
      .map((entry) => [canonicalizeUrl(entry.url), entry.title!] as const),
  );

  try {
    const parsed = JSON.parse(content) as {
      items?: Array<{
        title?: string;
        url?: string;
        summary?: string;
        publishedAt?: string;
        sourceName?: string;
        kind?: "web" | "x";
      }>;
    };
    if (Array.isArray(parsed.items)) {
      for (const [index, item] of parsed.items.entries()) {
        if (!item.url || !item.title) continue;
        const canonicalUrl = canonicalizeUrl(item.url);
        if (!verifiedUrls.has(canonicalUrl)) continue;
        const { publishedAt, dateUnknown } = parsePublishedAt(item.publishedAt);
        items.push({
          id: `search-${index}-${hashString(canonicalUrl)}`,
          title: item.title,
          url: item.url,
          canonicalUrl,
          publishedAt,
          dateUnknown,
          summary: item.summary,
          sourceName: item.sourceName ?? "Grok Live Search",
          kind: item.kind ?? "web",
          tags: ["live-search", ...(dateUnknown ? ["date-unknown"] : [])],
        });
      }
    }
  } catch {
    // Fall through to citation/annotation items.
  }

  if (items.length === 0) {
    for (const [index, entry] of verifiedEntries.entries()) {
      const canonicalUrl = canonicalizeUrl(entry.url);
      items.push({
        id: `citation-${index}-${hashString(canonicalUrl)}`,
        title: entry.title ?? titleByUrl.get(canonicalUrl) ?? `Search result ${index + 1}`,
        url: entry.url,
        canonicalUrl,
        publishedAt: "",
        dateUnknown: true,
        summary: content.slice(0, 280),
        sourceName: "Grok Live Search",
        kind: entry.url.includes("x.com") || entry.url.includes("twitter.com") ? "x" : "web",
        tags: ["live-search", "date-unknown"],
      });
    }
  }

  return items;
}

export function canonicalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    const trackingParams = [
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "ref",
      "fbclid",
      "gclid",
    ];
    for (const key of trackingParams) {
      parsed.searchParams.delete(key);
    }
    let normalized = parsed.toString();
    if (normalized.endsWith("/") && parsed.pathname !== "/") {
      normalized = normalized.slice(0, -1);
    }
    return normalized;
  } catch {
    return url.trim();
  }
}

export function hashString(input: string): string {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

export class GrokClient implements GrokProvider {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GrokClientOptions) {
    if (!options.apiKey) {
      throw new Error("XAI_API_KEY is required for live Grok requests");
    }
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? DEFAULT_XAI_BASE_URL).replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async chat(options: ChatOptions): Promise<GrokChatResponse> {
    const body = buildChatCompletionsBody(options);
    const payload = await this.requestJson("/chat/completions", body, options.maxRetries ?? 3);
    const choice = Array.isArray((payload as { choices?: unknown }).choices)
      ? ((payload as { choices: Array<{ message?: { content?: string } }> }).choices[0] ?? null)
      : null;
    const content = choice?.message?.content ?? "";
    return {
      content,
      model: options.model,
      citations: extractCitations(payload),
      raw: payload,
    };
  }

  async liveSearch(options: LiveSearchOptions): Promise<{
    content: string;
    items: SourceItem[];
    citations: string[];
    raw?: unknown;
  }> {
    const prompt = [
      "Search the web and X for recent, citable material about the topic below.",
      "Return JSON with shape {\"items\":[{\"title\",\"url\",\"summary\",\"publishedAt\",\"sourceName\",\"kind\"}]}.",
      "Only include real URLs you found via search tools. Prefer primary sources.",
      "If a publication date is unknown, omit publishedAt.",
      "",
      `Topic: ${options.query}`,
    ].join("\n");

    const body = buildResponsesBody({
      ...options,
      query: prompt,
    });

    const payload = await this.requestJson("/responses", body, options.maxRetries ?? 3);
    const content = extractTextFromResponses(payload);
    const citationObjects = extractUrlCitationsFromPayload(payload);
    const citations = citationObjects.map((item) => item.url);
    return {
      content,
      citations,
      raw: payload,
      items: parseSearchItems(content, citationObjects, payload),
    };
  }

  private async requestJson(
    path: string,
    body: Record<string, unknown>,
    maxRetries: number,
  ): Promise<unknown> {
    if ("search_parameters" in body) {
      throw new Error("Refusing to send deprecated search_parameters to the xAI API");
    }

    let attempt = 0;
    let lastError: unknown;

    while (attempt <= maxRetries) {
      try {
        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });

        if (response.status === 429 || response.status >= 500) {
          const retryAfter = Number(response.headers.get("retry-after") ?? "0");
          const delay = retryAfter > 0 ? retryAfter * 1000 : 250 * 2 ** attempt;
          attempt += 1;
          if (attempt > maxRetries) {
            throw new Error(`Grok API request failed after retries: HTTP ${response.status}`);
          }
          await sleep(delay);
          continue;
        }

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`Grok API error ${response.status}: ${text.slice(0, 500)}`);
        }

        return await response.json();
      } catch (error) {
        lastError = error;
        attempt += 1;
        if (attempt > maxRetries) break;
        await sleep(250 * 2 ** (attempt - 1));
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}

export interface MockGrokOptions {
  fixtureItems?: SourceItem[];
}

export class MockGrokProvider implements GrokProvider {
  private readonly fixtureItems: SourceItem[];

  constructor(options: MockGrokOptions = {}) {
    this.fixtureItems = options.fixtureItems ?? [];
  }

  async chat(options: ChatOptions): Promise<GrokChatResponse> {
    const system = options.messages.find((m) => m.role === "system")?.content ?? "";
    const user = options.messages.find((m) => m.role === "user")?.content ?? "";
    const blob = `${system}\n${user}`.toLowerCase();

    if (
      blob.includes("structured editorial reviewer") ||
      blob.includes("clarity, unsupported claims")
    ) {
      return {
        content: JSON.stringify({
          passed: true,
          clarityScore: 0.9,
          issues: [],
          summary: "Draft is clear, grounded, and link-backed.",
        }),
        model: options.model,
      };
    }

    if (blob.includes("rewrite research digests") || blob.includes("fix instructions:")) {
      const draft = this.buildMockDraft(user);
      return {
        content: JSON.stringify(draft),
        model: options.model,
        citations: draft.citations,
      };
    }

    if (blob.includes("rank research themes") || blob.includes("select up to")) {
      const topics = this.fixtureItems.slice(0, 3).map((item, index) => ({
        title: item.title,
        rationale: `High relevance from ${item.sourceName}.`,
        sourceIds: [item.id],
        citations: [canonicalizeUrl(item.canonicalUrl || item.url)],
        rank: index + 1,
      }));
      return {
        content: JSON.stringify({ topics }),
        model: options.model,
        citations: topics.flatMap((t) => t.citations),
      };
    }

    const draft = this.buildMockDraft(user);
    return {
      content: JSON.stringify(draft),
      model: options.model,
      citations: draft.citations,
    };
  }

  async liveSearch(_options: LiveSearchOptions): Promise<{
    content: string;
    items: SourceItem[];
    citations: string[];
    raw?: unknown;
  }> {
    const items = this.fixtureItems.filter((item) => item.kind === "web" || item.kind === "x");
    return {
      content: JSON.stringify({ items }),
      items,
      citations: items.map((item) => item.canonicalUrl),
    };
  }

  private buildMockDraft(prompt: string): {
    title: string;
    summary: string;
    body: string;
    sections: Array<{ heading: string; body: string; citations: string[] }>;
    citations: string[];
    topic: string;
    generatedAt: string;
  } {
    const citations = this.fixtureItems
      .slice(0, 4)
      .map((item) => canonicalizeUrl(item.canonicalUrl || item.url));
    const topicMatch = /^topic:\s*(.+)$/im.exec(prompt);
    const topic = topicMatch?.[1]?.trim() ?? "AI research";
    const lines = this.fixtureItems.slice(0, 3).map((item) => {
      const url = canonicalizeUrl(item.canonicalUrl || item.url);
      return `- **${item.title}** — ${item.summary ?? "Notable development."} ([source](${url}))`;
    });

    const body = [
      `## Highlights`,
      "",
      ...lines,
      "",
      "## Why it matters",
      "",
      `This mock digest summarizes recent material related to ${topic}. All links come from the gathered source pool.`,
    ].join("\n");

    return {
      title: `Research digest: ${topic}`,
      summary: `A concise, source-grounded overview of recent developments in ${topic}.`,
      body,
      sections: [
        {
          heading: "Highlights",
          body: lines.join("\n"),
          citations,
        },
      ],
      citations,
      topic,
      generatedAt: new Date().toISOString(),
    };
  }
}

export function createGrokProvider(options: {
  mock?: boolean;
  apiKey?: string;
  baseUrl?: string;
  fixtureItems?: SourceItem[];
  fetchImpl?: typeof fetch;
}): GrokProvider {
  if (options.mock) {
    return new MockGrokProvider({ fixtureItems: options.fixtureItems });
  }
  return new GrokClient({
    apiKey: options.apiKey ?? process.env.XAI_API_KEY ?? "",
    baseUrl: options.baseUrl ?? process.env.XAI_BASE_URL ?? DEFAULT_XAI_BASE_URL,
    fetchImpl: options.fetchImpl,
  });
}
