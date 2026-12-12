import { describe, expect, it, vi } from "vitest";
import { writeMarkdownDigest } from "../src/output/markdown.js";
import { assertPrivateTelegramChat, sendTelegramDraft } from "../src/output/telegram.js";
import type { PipelineResult } from "../src/pipeline/types.js";
import { resolveSafeOutputPath } from "../src/util/paths.js";

const baseResult: PipelineResult = {
  topic: "AI agents",
  since: "7d",
  items: [],
  topics: [],
  draft: {
    title: "Digest",
    summary: "Summary",
    body: "Body content that is long enough for a digest. ".repeat(10),
    sections: [],
    citations: [],
    topic: "AI agents",
    generatedAt: "../../../tmp/evil-date",
  },
  review: { passed: true, clarityScore: 1, issues: [], summary: "ok" },
  factCheck: {
    passed: true,
    issues: [],
    verifiedUrls: [],
    rejectedUrls: [],
    charCount: 100,
    linkCount: 0,
    withinDateWindow: true,
  },
  mock: true,
  warnings: [],
};

describe("security helpers", () => {
  it("confines output paths to outDir and ignores model generatedAt", async () => {
    expect(resolveSafeOutputPath("/tmp/out", "../evil.md")).toBe("/tmp/out/evil.md");
    expect(resolveSafeOutputPath("/tmp/out", "/etc/passwd")).toBe("/tmp/out/passwd");

    const filePath = await writeMarkdownDigest({
      result: baseResult,
      outDir: "/tmp/grok-digest-safe-out",
      now: new Date("2026-04-01T00:00:00.000Z"),
    });

    expect(filePath).toBe("/tmp/grok-digest-safe-out/2026-04-01-ai-agents.md");
    expect(filePath).not.toContain("evil-date");
  });

  it("rejects non-private Telegram chats and disables delivery under Vitest", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ ok: true, result: { type: "channel", title: "Public Channel" } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(
      assertPrivateTelegramChat({
        botToken: "token",
        chatId: "-1001",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/non-private|channel/i);

    const groupFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { type: "supergroup", title: "Group" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      assertPrivateTelegramChat({
        botToken: "token",
        chatId: "-1002",
        fetchImpl: groupFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/non-private/i);

    const result = await sendTelegramDraft({
      draftMarkdown: "hello",
      enabled: true,
      botToken: "token",
      chatId: "123",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.sent).toBe(false);
    expect(result.reason).toMatch(/tests are running/i);
  });
});
