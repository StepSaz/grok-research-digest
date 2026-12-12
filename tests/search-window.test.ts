import { describe, expect, it, vi } from "vitest";
import pipelineConfig from "../src/config/pipeline.json" with { type: "json" };
import { gatherSources } from "../src/pipeline/gather.js";
import type { PipelineConfig, SourcesConfig } from "../src/pipeline/types.js";
import { GrokClient, parseSearchItems } from "../src/providers/grok.js";

const window = {
  since: new Date("2026-03-01T00:00:00.000Z"),
  until: new Date("2026-03-07T12:00:00.000Z"),
};

describe("live search date handling and gather resilience", () => {
  it("marks undated search items instead of stamping the window end", () => {
    const items = parseSearchItems(
      JSON.stringify({
        items: [
          {
            title: "Undated but titled result",
            url: "https://example.com/research/undated",
          },
        ],
      }),
      [],
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.dateUnknown).toBe(true);
    expect(items[0]?.publishedAt).toBe("");
  });

  it("keeps an undated live-search hit after a delayed response", async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return new Response(
        JSON.stringify({
          output_text: JSON.stringify({
            items: [
              {
                title: "Undated live result",
                url: "https://example.com/research/live-undated",
                summary: "A usable result without a publication date.",
              },
            ],
          }),
          output: [
            {
              content: [
                {
                  annotations: [
                    {
                      type: "url_citation",
                      url: "https://example.com/research/live-undated",
                      title: "Undated live result",
                    },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const provider = new GrokClient({
      apiKey: "test-key-not-real",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const gathered = await gatherSources({
      topic: "AI agents",
      window,
      config: pipelineConfig as PipelineConfig,
      sources: { rss: [], hnQueries: [] } satisfies SourcesConfig,
      provider,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(gathered.items.map((item) => item.canonicalUrl)).toContain(
      "https://example.com/research/live-undated",
    );
    expect(gathered.items[0]?.dateUnknown).toBe(true);
  });

  it("continues gathering when one source rejects via Promise.allSettled", async () => {
    const provider = {
      chat: vi.fn(),
      liveSearch: vi.fn().mockRejectedValue(new Error("search unavailable")),
    };

    const gathered = await gatherSources({
      topic: "AI agents",
      window,
      config: pipelineConfig as PipelineConfig,
      sources: {
        rss: [],
        hnQueries: [{ id: "q", query: "AI agents" }],
      },
      provider: provider as never,
      fetchImpl: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            hits: [
              {
                objectID: "9",
                title: "HN survivor",
                url: "https://example.com/hn-survivor",
                created_at: "2026-03-02T00:00:00.000Z",
                points: 90,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ) as unknown as typeof fetch,
    });

    expect(gathered.warnings.some((warning) => warning.includes("Grok live search"))).toBe(true);
    expect(gathered.items.some((item) => item.title === "HN survivor")).toBe(true);
  });
});
