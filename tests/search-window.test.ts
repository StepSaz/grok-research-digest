import { describe, expect, it, vi } from "vitest";
import pipelineConfig from "../src/config/pipeline.json" with { type: "json" };
import { gatherSources } from "../src/pipeline/gather.js";
import type { PipelineConfig, SourcesConfig } from "../src/pipeline/types.js";
import { GrokClient, parseSearchItems } from "../src/providers/grok.js";
import { exclusiveToDateString } from "../src/util/time.js";

const window = {
  since: new Date("2026-03-01T00:00:00.000Z"),
  until: new Date("2026-03-07T12:00:00.000Z"),
};

describe("live search date handling and gather resilience", () => {
  it("rejects freeform model URLs when annotations and citations are empty", () => {
    const items = parseSearchItems(
      JSON.stringify({
        items: [
          {
            title: "Unverified freeform result",
            url: "https://example.com/research/undated",
          },
        ],
      }),
      [],
      {},
    );

    expect(items).toHaveLength(0);
  });

  it("keeps an undated live-search hit only when annotations verify it", async () => {
    const fetchImpl = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        tools?: Array<{ type?: string; to_date?: string }>;
      };
      const xTool = body.tools?.find((tool) => tool.type === "x_search");
      expect(xTool?.to_date).toBe(exclusiveToDateString(window.until));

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

  it("computes an exclusive UTC to_date one day after the window end", () => {
    expect(exclusiveToDateString(new Date("2026-03-07T12:00:00.000Z"))).toBe("2026-03-08");
    expect(exclusiveToDateString(new Date("2026-12-31T23:59:59.000Z"))).toBe("2027-01-01");
  });
});
