import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseArgs } from "../src/cli.js";
import { deliverTelegramIfAllowed } from "../src/output/telegram.js";
import { runPipeline } from "../src/pipeline/run.js";
import type { FactCheckReport, PipelineConfig } from "../src/pipeline/types.js";
import { validateDraft } from "../src/validate/validator.js";
import pipelineConfig from "../src/config/pipeline.json" with { type: "json" };

describe("end-to-end --mock pipeline", () => {
  it("parses CLI flags for mock runs", () => {
    const args = parseArgs([
      "--topic",
      "AI agents",
      "--since",
      "7d",
      "--mock",
      "--format",
      "markdown",
    ]);
    expect(args).toMatchObject({
      topic: "AI agents",
      since: "7d",
      mock: true,
      format: "markdown",
    });
  });

  it("produces a grounded markdown digest without an API key", async () => {
    const outDir = await mkdtemp(path.join(os.tmpdir(), "grok-digest-"));
    const result = await runPipeline({
      topic: "AI agents",
      since: "7d",
      mock: true,
      outDir,
      format: "markdown",
    });

    expect(result.mock).toBe(true);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.topics.length).toBeGreaterThan(0);
    expect(result.draft.body.length).toBeGreaterThan(100);
    expect(result.factCheck.passed).toBe(true);
    expect(result.factCheck.rejectedUrls).toEqual([]);
    expect(result.outputPath).toBeTruthy();

    const recheck = validateDraft({
      draft: result.draft,
      items: result.items,
      topics: result.topics,
      review: result.review,
      window: {
        since: new Date("2026-01-01T00:00:00.000Z"),
        until: new Date("2026-12-31T23:59:59.000Z"),
      },
      config: pipelineConfig as PipelineConfig,
    });
    expect(recheck.passed).toBe(true);

    const markdown = await readFile(result.outputPath!, "utf8");
    expect(markdown).toContain("# ");
    expect(markdown).toContain("Source appendix");
    expect(markdown).toContain("Draft only");
    expect(markdown).not.toMatch(/@gmail\.com|api[_-]?key\s*=\s*[A-Za-z0-9]{20,}/i);
  });

  it("blocks telegram when factCheck.passed is false and does not call the sender", async () => {
    const send = vi.fn().mockResolvedValue({ sent: true, messageId: 1 });
    const failed: FactCheckReport = {
      passed: false,
      issues: [
        {
          code: "missing_links",
          severity: "error",
          message: "Expected at least 2 verified links in the draft body, found 0.",
        },
      ],
      verifiedUrls: [],
      rejectedUrls: [],
      charCount: 100,
      linkCount: 0,
      withinDateWindow: true,
    };

    const delivery = await deliverTelegramIfAllowed({
      factCheck: failed,
      draftMarkdown: "# draft",
      enabled: true,
      send,
    });

    expect(delivery.sent).toBe(false);
    expect(delivery.warning).toMatch(/factCheck\.passed is false/i);
    expect(send).not.toHaveBeenCalled();

    // Integration: when the pipeline gate receives a failing report, the injected sender is unused.
    const pipelineSender = vi.fn().mockResolvedValue({ sent: true, messageId: 99 });
    const blocked = await deliverTelegramIfAllowed({
      factCheck: { ...failed, passed: false },
      draftMarkdown: "# still blocked",
      enabled: true,
      send: pipelineSender,
    });
    expect(blocked.sent).toBe(false);
    expect(pipelineSender).not.toHaveBeenCalled();
  });
});
