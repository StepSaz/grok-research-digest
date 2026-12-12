import { describe, expect, it, vi } from "vitest";
import {
  buildChatCompletionsBody,
  buildResponsesBody,
  buildSearchOptions,
  extractUrlCitationsFromPayload,
  GrokClient,
  parseSearchItems,
  searchOptionsToTools,
} from "../src/providers/grok.js";

describe("Grok provider request shaping", () => {
  it("builds search options without emitting search_parameters on chat bodies", () => {
    const search = buildSearchOptions({
      mode: "on",
      sources: ["web", "x"],
      fromDate: "2026-03-01",
      toDate: "2026-03-07",
      maxSearchResults: 8,
      returnCitations: true,
    });

    expect(search.sources).toEqual([{ type: "web" }, { type: "x" }]);

    const body = buildChatCompletionsBody({
      model: "grok-4-fast",
      temperature: 0.1,
      json: true,
      messages: [{ role: "user", content: "hello" }],
    });

    expect(body.model).toBe("grok-4-fast");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body).not.toHaveProperty("search_parameters");
  });

  it("maps search options into web_search and x_search tools only", () => {
    const search = buildSearchOptions({
      sources: ["web", "x"],
      fromDate: "2026-03-01",
      toDate: "2026-03-07",
    });

    expect(searchOptionsToTools(search)).toEqual([
      { type: "web_search" },
      { type: "x_search", from_date: "2026-03-01", to_date: "2026-03-07" },
    ]);

    const body = buildResponsesBody({
      model: "grok-4-fast",
      query: "AI agents",
      search,
    });

    expect(body.tools).toEqual([
      { type: "web_search" },
      { type: "x_search", from_date: "2026-03-01", to_date: "2026-03-07" },
    ]);
    expect(body).not.toHaveProperty("search_parameters");
  });

  it("only accepts annotation-verified urls and rejects empty-citation freeform text", () => {
    const payload = {
      output: [
        {
          content: [
            {
              type: "output_text",
              text: JSON.stringify({
                items: [
                  {
                    title: "Annotated result",
                    url: "https://example.com/annotated",
                    summary: "Verified via annotation",
                  },
                  {
                    title: "Hallucinated freeform url",
                    url: "https://evil.example/made-up",
                  },
                ],
              }),
              annotations: [
                {
                  type: "url_citation",
                  url: "https://example.com/annotated",
                  title: "Annotated result",
                },
              ],
            },
          ],
        },
      ],
    };

    const citations = extractUrlCitationsFromPayload(payload);
    expect(citations.map((item) => item.url)).toEqual(["https://example.com/annotated"]);

    const items = parseSearchItems(
      (payload.output[0]!.content[0] as { text: string }).text,
      citations,
      payload,
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.canonicalUrl).toBe("https://example.com/annotated");
    expect(items[0]?.dateUnknown).toBe(true);

    const rejected = parseSearchItems(
      JSON.stringify({
        items: [{ title: "Only freeform", url: "https://evil.example/freeform" }],
      }),
      [],
      { output: [] },
    );
    expect(rejected).toEqual([]);
  });

  it("posts chat completions with Authorization and retries on 429", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "0" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "{\"ok\":true}" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const client = new GrokClient({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.x.ai/v1",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const result = await client.chat({
      model: "grok-4-fast",
      messages: [{ role: "user", content: "ping" }],
      json: true,
      maxRetries: 2,
    });

    expect(result.content).toContain("ok");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const firstCall = fetchImpl.mock.calls[0];
    expect(firstCall?.[0]).toBe("https://api.x.ai/v1/chat/completions");
    const body = JSON.parse(String((firstCall?.[1] as RequestInit).body));
    expect(body).not.toHaveProperty("search_parameters");
  });
});
