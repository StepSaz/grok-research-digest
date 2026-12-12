import { describe, expect, it } from "vitest";
import pipelineConfig from "../src/config/pipeline.json" with { type: "json" };
import { MOCK_SOURCE_ITEMS } from "../src/fixtures/mock-sources.js";
import { renderMarkdown } from "../src/output/markdown.js";
import type { DigestDraft, PipelineConfig, PipelineResult } from "../src/pipeline/types.js";
import {
  extractCanonicalUrls,
  extractUrls,
  validateDraft,
} from "../src/validate/validator.js";

const config = pipelineConfig as PipelineConfig;

function draftWith(body: string, citations: string[], title = "Test digest"): DigestDraft {
  return {
    title,
    summary: "Summary",
    body,
    sections: [],
    citations,
    topic: "AI agents",
    generatedAt: "2026-03-07T00:00:00.000Z",
  };
}

describe("validateDraft", () => {
  const window = {
    since: new Date("2026-01-01T00:00:00.000Z"),
    until: new Date("2026-12-31T23:59:59.000Z"),
  };

  it("extracts and deduplicates canonical urls", () => {
    expect(
      extractUrls("See https://example.com/a/ and [x](https://example.com/a?utm_source=x)."),
    ).toHaveLength(2);
    expect(
      extractCanonicalUrls(
        "See https://example.com/a/ and [x](https://example.com/a?utm_source=x).",
      ),
    ).toEqual(["https://example.com/a"]);
  });

  it("passes when all URLs exist in the source pool", () => {
    const urls = MOCK_SOURCE_ITEMS.slice(0, 3).map((item) => item.canonicalUrl);
    const report = validateDraft({
      draft: draftWith(
        `## Notes\n\n- one ([s](${urls[0]}))\n- two ([s](${urls[1]}))\n- three ([s](${urls[2]}))\n\n${"x".repeat(220)}`,
        urls,
      ),
      items: MOCK_SOURCE_ITEMS,
      window,
      config,
    });

    expect(report.passed).toBe(true);
    expect(report.rejectedUrls).toEqual([]);
    expect(report.linkCount).toBeGreaterThanOrEqual(2);
  });

  it("rejects fabricated / hallucinated URLs including title fields", () => {
    const real = MOCK_SOURCE_ITEMS[0]!.canonicalUrl;
    const fake = "https://totally-made-up.example/hallucinated-paper";
    const report = validateDraft({
      draft: draftWith(
        `Claim backed by a fake link ([nope](${fake})) and a real one ([ok](${real})).\n\n${"y".repeat(220)}`,
        [real, fake],
        `Digest with ${fake}`,
      ),
      items: MOCK_SOURCE_ITEMS,
      window,
      config,
    });

    expect(report.passed).toBe(false);
    expect(report.rejectedUrls).toContain(fake);
    expect(report.issues.some((issue) => issue.code.startsWith("hallucinated"))).toBe(true);
  });

  it("fails minLinks when the draft body has zero links even if the appendix has sources", () => {
    const bodyWithoutLinks = `## Notes\n\nNo citations in the body.\n\n${"z".repeat(220)}`;
    const draft = draftWith(bodyWithoutLinks, []);
    const preview: PipelineResult = {
      topic: "AI agents",
      since: "7d",
      items: MOCK_SOURCE_ITEMS,
      topics: [],
      draft,
      review: { passed: true, clarityScore: 1, issues: [], summary: "ok" },
      factCheck: {
        passed: true,
        issues: [],
        verifiedUrls: [],
        rejectedUrls: [],
        charCount: bodyWithoutLinks.length,
        linkCount: 0,
        withinDateWindow: true,
      },
      mock: true,
      warnings: [],
    };

    const report = validateDraft({
      draft,
      items: MOCK_SOURCE_ITEMS,
      window,
      config,
      renderedMarkdown: renderMarkdown(preview),
    });

    expect(report.linkCount).toBe(0);
    expect(report.passed).toBe(false);
    expect(report.issues.some((issue) => issue.code === "missing_links")).toBe(true);
  });

  it("rejects unverified URLs that appear only in review.summary / rendered metadata", () => {
    const real = MOCK_SOURCE_ITEMS[0]!.canonicalUrl;
    const sneak = "https://sneaky.example/not-in-pool";
    const draft = draftWith(
      `## Notes\n\n- grounded ([s](${real}))\n- another ([s](${MOCK_SOURCE_ITEMS[1]!.canonicalUrl}))\n\n${"q".repeat(220)}`,
      [real, MOCK_SOURCE_ITEMS[1]!.canonicalUrl],
    );

    const report = validateDraft({
      draft,
      items: MOCK_SOURCE_ITEMS,
      window,
      config,
      review: { summary: `Looks good except see ${sneak}` },
    });

    expect(report.passed).toBe(false);
    expect(report.rejectedUrls).toContain(sneak);
    expect(report.linkCount).toBeGreaterThanOrEqual(2);
  });

  it("warns on undated sources without failing", () => {
    const urls = MOCK_SOURCE_ITEMS.slice(0, 2).map((item) => item.canonicalUrl);
    const report = validateDraft({
      draft: draftWith(
        `## Notes\n\n- one ([s](${urls[0]}))\n- two ([s](${urls[1]}))\n\n${"z".repeat(220)}`,
        urls,
      ),
      items: [
        ...MOCK_SOURCE_ITEMS.slice(0, 2),
        {
          ...MOCK_SOURCE_ITEMS[2]!,
          publishedAt: "",
          dateUnknown: true,
        },
      ],
      window,
      config,
    });

    expect(report.passed).toBe(true);
    expect(report.issues.some((issue) => issue.code === "date_unknown")).toBe(true);
  });
});
