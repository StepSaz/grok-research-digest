import { describe, expect, it, vi } from "vitest";
import {
  buildChatCompletionsBody,
  buildResponsesBody,
  buildSearchParameters,
  GrokClient,
  searchParametersToTools,
} from "../src/providers/grok.js";

describe("Grok provider request shaping", () => {
  it("builds classic search_parameters from config-like input", () => {
    const search = buildSearchParameters({
      mode: "on",
      sources: ["web", "x"],
      fromDate: "2026-03-01",
      toDate: "2026-03-07",
      maxSearchResults: 8,
      returnCitations: true,
    });

    expect(search).toEqual({
      mode: "on",
      sources: [{ type: "web" }, { type: "x" }],
      from_date: "2026-03-01",
      to_date: "2026-03-07",
      max_search_results: 8,
      return_citations: true,
    });
  });

  it("includes search_parameters on chat completion bodies when search is enabled", () => {
    const search = buildSearchParameters({ sources: ["web", "x"], mode: "auto" });
    const body = buildChatCompletionsBody({
      model: "grok-3-mini",
      temperature: 0.1,
      json: true,
      search,
      messages: [{ role: "user", content: "hello" }],
    });

    expect(body.model).toBe("grok-3-mini");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.search_parameters).toEqual(search);
  });

  it("maps search_parameters into web_search and x_search tools for Responses", () => {
    const search = buildSearchParameters({
      sources: ["web", "x"],
      fromDate: "2026-03-01",
      toDate: "2026-03-07",
    });

    expect(searchParametersToTools(search)).toEqual([
      { type: "web_search" },
      { type: "x_search", from_date: "2026-03-01", to_date: "2026-03-07" },
    ]);

    const body = buildResponsesBody({
      model: "grok-3-mini",
      query: "AI agents",
      search,
    });

    expect(body.tools).toEqual([
      { type: "web_search" },
      { type: "x_search", from_date: "2026-03-01", to_date: "2026-03-07" },
    ]);
    expect(body.search_parameters).toEqual(search);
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
      model: "grok-3-mini",
      messages: [{ role: "user", content: "ping" }],
      json: true,
      maxRetries: 2,
    });

    expect(result.content).toContain("ok");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const firstCall = fetchImpl.mock.calls[0];
    expect(firstCall?.[0]).toBe("https://api.x.ai/v1/chat/completions");
    expect((firstCall?.[1] as RequestInit).headers).toMatchObject({
      Authorization: "Bearer test-key-not-real",
    });
  });
});
