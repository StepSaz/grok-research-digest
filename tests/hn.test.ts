import { describe, expect, it } from "vitest";
import { parseHnHits } from "../src/sources/hn.js";

describe("parseHnHits", () => {
  const window = {
    since: new Date("2026-03-01T00:00:00.000Z"),
    until: new Date("2026-03-10T00:00:00.000Z"),
  };

  it("filters by points and date window", () => {
    const items = parseHnHits(
      [
        {
          objectID: "1",
          title: "High signal story",
          url: "https://example.com/hn-story",
          created_at: "2026-03-02T08:00:00.000Z",
          points: 120,
          author: "alice",
        },
        {
          objectID: "2",
          title: "Low points",
          url: "https://example.com/low",
          created_at: "2026-03-02T08:00:00.000Z",
          points: 10,
        },
        {
          objectID: "3",
          title: "Too old",
          url: "https://example.com/old",
          created_at: "2025-01-01T08:00:00.000Z",
          points: 200,
        },
      ],
      { id: "ai-agents", query: "AI agents", tags: ["ai"] },
      window,
      50,
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe("hn-ai-agents-1");
    expect(items[0]?.score).toBe(120);
    expect(items[0]?.canonicalUrl).toBe("https://example.com/hn-story");
    expect(items[0]?.summary).toContain("120 points");
  });

  it("falls back to HN item URL when story URL is missing", () => {
    const items = parseHnHits(
      [
        {
          objectID: "42",
          title: "Ask HN style",
          created_at_i: Math.floor(new Date("2026-03-04T00:00:00.000Z").getTime() / 1000),
          points: 75,
        },
      ],
      { id: "q", query: "agents" },
      window,
      50,
    );

    expect(items[0]?.canonicalUrl).toBe("https://news.ycombinator.com/item?id=42");
  });
});
