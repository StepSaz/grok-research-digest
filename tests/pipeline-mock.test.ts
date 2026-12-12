import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/cli.js";
import { runPipeline } from "../src/pipeline/run.js";
import { validateDraft } from "../src/validate/validator.js";
import pipelineConfig from "../src/config/pipeline.json";
import type { PipelineConfig } from "../src/pipeline/types.js";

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

    const recheck = validateDraft({
      draft: result.draft,
      items: result.items,
      window: {
        since: new Date("2026-01-01T00:00:00.000Z"),
        until: new Date("2026-12-31T23:59:59.000Z"),
      },
      config: pipelineConfig as PipelineConfig,
    });
    expect(recheck.passed).toBe(true);

    const files = await readFile(
      path.join(
        outDir,
        `${result.draft.generatedAt.slice(0, 10)}-ai-agents.md`,
      ),
      "utf8",
    );
    expect(files).toContain("# ");
    expect(files).toContain("Source appendix");
    expect(files).toContain("Draft only");
    expect(files).not.toMatch(/@gmail\.com|api[_-]?key\s*=\s*[A-Za-z0-9]{20,}/i);
  });
});
