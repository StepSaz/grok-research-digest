import { describe, expect, it, vi } from "vitest";
import pipelineConfig from "../src/config/pipeline.json";
import { gatherSources } from "../src/pipeline/gather.js";
import type { PipelineConfig, SourcesConfig } from "../src/pipeline/types.js";
import { GrokClient, parseSearchItems } from "../src/providers/grok.js";

const window = {
  since: new Date("2026-03-01T00:00:00.000Z"),
  until: new Date("2026-03-07T12:00:00.000Z"),
};

describe("live search date fallback", () => {
  it("stamps undated search items with the captured window end", () => {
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
      window.until.toISOString(),
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.publishedAt).toBe(window.until.toISOString());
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
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const provider = new GrokClient({
      apiKey: "test-key-not-real",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const items = await gatherSources({
      topic: "AI agents",
      window,
      config: pipelineConfig as PipelineConfig,
      sources: { rss: [], hnQueries: [] } satisfies SourcesConfig,
      provider,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(items.map((item) => item.canonicalUrl)).toContain(
      "https://example.com/research/live-undated",
    );
  });
});
