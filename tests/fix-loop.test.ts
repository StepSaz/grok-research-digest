import { describe, expect, it, vi } from "vitest";
import { MOCK_SOURCE_ITEMS } from "../src/fixtures/mock-sources.js";
import { runPipeline } from "../src/pipeline/run.js";
import { canonicalizeUrl, createGrokProvider, type ChatOptions } from "../src/providers/grok.js";

describe("review/fix loop", () => {
  it("runs up to maxFixPasses fixes when reviewPasses is 1 and never re-reviews an unchanged draft", async () => {
    const base = createGrokProvider({ mock: true, fixtureItems: MOCK_SOURCE_ITEMS });
    let reviewCalls = 0;
    let fixCalls = 0;
    const reviewedDraftBodies: string[] = [];

    const provider = {
      async chat(options: ChatOptions) {
        const blob = options.messages.map((m) => m.content).join("\n").toLowerCase();
        if (
          blob.includes("structured editorial reviewer") ||
          blob.includes("clarity, unsupported claims")
        ) {
          reviewCalls += 1;
          const draftJson = options.messages.find((m) => m.role === "user")?.content ?? "";
          reviewedDraftBodies.push(draftJson);
          const passed = fixCalls >= 2;
          return {
            content: JSON.stringify({
              passed,
              clarityScore: passed ? 0.9 : 0.2,
              issues: passed
                ? []
                : [{ code: "needs_fix", severity: "error", message: "Needs another fix" }],
              summary: passed ? "ok" : "needs work",
            }),
            model: options.model,
          };
        }

        if (blob.includes("rewrite research digests") || blob.includes("fix instructions:")) {
          fixCalls += 1;
          const citations = MOCK_SOURCE_ITEMS.slice(0, 3).map((item) =>
            canonicalizeUrl(item.canonicalUrl || item.url),
          );
          return {
            content: JSON.stringify({
              title: `Fixed digest pass ${fixCalls}`,
              summary: "Fixed summary",
              body: [
                `## Highlights`,
                "",
                `- item ([s](${citations[0]}))`,
                `- item ([s](${citations[1]}))`,
                `- item ([s](${citations[2]}))`,
                "",
                "x".repeat(220),
              ].join("\n"),
              sections: [],
              citations,
              topic: "AI agents",
              generatedAt: new Date().toISOString(),
            }),
            model: options.model,
            citations,
          };
        }

        return base.chat(options);
      },
      liveSearch: base.liveSearch.bind(base),
    };

    const result = await runPipeline({
      topic: "AI agents",
      since: "7d",
      mock: true,
      format: "json",
      writeOutput: false,
      provider,
    });

    expect(fixCalls).toBe(2);
    expect(reviewCalls).toBe(3); // initial + one after each fix
    expect(new Set(reviewedDraftBodies).size).toBe(reviewedDraftBodies.length);
    expect(result.review.passed).toBe(true);
  });
});
