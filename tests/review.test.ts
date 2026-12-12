import { describe, expect, it, vi } from "vitest";
import pipelineConfig from "../src/config/pipeline.json" with { type: "json" };
import { MOCK_SOURCE_ITEMS } from "../src/fixtures/mock-sources.js";
import { reviewDraft } from "../src/pipeline/review.js";
import type { DigestDraft, PipelineConfig } from "../src/pipeline/types.js";
import type { GrokProvider } from "../src/providers/grok.js";

describe("reviewDraft", () => {
  it("includes source titles and summaries in the review prompt", async () => {
    const chat = vi.fn().mockResolvedValue({
      content: JSON.stringify({
        passed: true,
        clarityScore: 0.8,
        issues: [],
        summary: "ok",
      }),
      model: "grok-4",
    });
    const provider = { chat, liveSearch: vi.fn() } as unknown as GrokProvider;
    const draft: DigestDraft = {
      title: "Digest",
      summary: "Summary",
      body: "A claim with a real link.",
      sections: [],
      citations: [MOCK_SOURCE_ITEMS[0]!.canonicalUrl],
      topic: "AI agents",
      generatedAt: "2026-03-07T00:00:00.000Z",
    };

    await reviewDraft({
      draft,
      items: MOCK_SOURCE_ITEMS.slice(0, 2),
      topics: [],
      config: pipelineConfig as PipelineConfig,
      provider,
    });

    const prompt = chat.mock.calls[0]?.[0]?.messages?.[1]?.content as string;
    expect(prompt).toContain("Source pack:");
    expect(prompt).toContain(MOCK_SOURCE_ITEMS[0]!.title);
    expect(prompt).toContain(MOCK_SOURCE_ITEMS[0]!.summary ?? "");
    expect(prompt).toContain(MOCK_SOURCE_ITEMS[1]!.title);
  });
});
