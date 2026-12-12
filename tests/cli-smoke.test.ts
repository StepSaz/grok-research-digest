import { mkdtemp, readFile, symlink, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isCliEntrypoint, loadDotEnv, parseArgs } from "../src/cli.js";

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("CLI entrypoint and smoke", () => {
  beforeAll(async () => {
    await execFileAsync("npm", ["run", "build"], { cwd: repoRoot });
  }, 60_000);

  it("resolves npm bin symlinks via realpath", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "grok-cli-link-"));
    const target = path.join(repoRoot, "dist/cli.js");
    const link = path.join(dir, "grok-research-digest");
    await symlink(target, link);
    expect(isCliEntrypoint(link, pathToFileURL(target).href)).toBe(true);
  });

  it("loads .env without overriding existing vars", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "grok-dotenv-"));
    const envPath = path.join(dir, ".env");
    await mkdir(dir, { recursive: true });
    const { writeFile } = await import("node:fs/promises");
    await writeFile(envPath, "SMOKE_DOTENV_VALUE=from-file\nEXISTING_SMOKE=file\n", "utf8");
    process.env.EXISTING_SMOKE = "already-set";
    delete process.env.SMOKE_DOTENV_VALUE;
    await loadDotEnv(envPath);
    expect(process.env.SMOKE_DOTENV_VALUE).toBe("from-file");
    expect(process.env.EXISTING_SMOKE).toBe("already-set");
  });

  it("runs built dist/cli.js in markdown and json modes", async () => {
    const outDir = await mkdtemp(path.join(os.tmpdir(), "grok-cli-smoke-"));
    const cli = path.join(repoRoot, "dist/cli.js");

    const markdown = await execFileAsync(
      process.execPath,
      [cli, "--topic", "AI agents", "--since", "7d", "--mock", "--out", outDir],
      { cwd: repoRoot, env: { ...process.env, DIGEST_OUTPUT_DIR: outDir } },
    );
    expect(markdown.stdout).toContain("Research digest");
    expect(markdown.stdout).toContain("Source appendix");

    const json = await execFileAsync(
      process.execPath,
      [cli, "--topic", "AI agents", "--since", "7d", "--mock", "--format", "json"],
      { cwd: repoRoot, env: { ...process.env } },
    );
    const parsed = JSON.parse(json.stdout);
    expect(parsed.mock).toBe(true);
    expect(parsed.factCheck.passed).toBe(true);
    expect(parsed.draft.body.length).toBeGreaterThan(100);

    const args = parseArgs(["--format", "json", "--mock"]);
    expect(args.format).toBe("json");

    const files = await readFile(
      path.join(outDir, `${new Date().toISOString().slice(0, 10)}-ai-agents.md`),
      "utf8",
    ).catch(async () => {
      const { readdir } = await import("node:fs/promises");
      const names = await readdir(outDir);
      return readFile(path.join(outDir, names[0]!), "utf8");
    });
    expect(files).toContain("Draft only");
  }, 60_000);
});
