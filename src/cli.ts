#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runPipeline } from "./pipeline/run.js";
import { renderMarkdown } from "./output/markdown.js";

export interface CliArgs {
  topic: string;
  since: string;
  out?: string;
  config?: string;
  sources?: string;
  mock: boolean;
  format: "markdown" | "json";
  telegram: boolean;
  help: boolean;
}

export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    topic: "AI agents",
    since: "7d",
    mock: false,
    format: "markdown",
    telegram: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    switch (arg) {
      case "--topic":
        if (!next) throw new Error("--topic requires a value");
        args.topic = next;
        i += 1;
        break;
      case "--since":
        if (!next) throw new Error("--since requires a value");
        args.since = next;
        i += 1;
        break;
      case "--out":
        if (!next) throw new Error("--out requires a value");
        args.out = next;
        i += 1;
        break;
      case "--config":
        if (!next) throw new Error("--config requires a value");
        args.config = next;
        i += 1;
        break;
      case "--sources":
        if (!next) throw new Error("--sources requires a value");
        args.sources = next;
        i += 1;
        break;
      case "--format":
        if (next !== "markdown" && next !== "json") {
          throw new Error("--format must be markdown or json");
        }
        args.format = next;
        i += 1;
        break;
      case "--mock":
        args.mock = true;
        break;
      case "--telegram":
        args.telegram = true;
        break;
      case "--help":
      case "-h":
        args.help = true;
        break;
      default:
        if (arg?.startsWith("-")) {
          throw new Error(`Unknown argument: ${arg}`);
        }
    }
  }

  return args;
}

export function printHelp(): void {
  const help = `
grok-research-digest — multi-step AI research digest pipeline (draft-only)

Usage:
  npx grok-research-digest --topic "AI agents" --since 7d
  npx grok-research-digest --topic "AI agents" --since 7d --mock
  npx grok-research-digest --topic "LLM evals" --since 3d --format json

Options:
  --topic <text>       Research topic (default: "AI agents")
  --since <window>     Relative window like 7d / 24h, or an ISO date
  --out <dir>          Output directory for Markdown digests
  --config <path>      Pipeline JSON config override
  --sources <path>     Sources JSON config override
  --format <type>      markdown (default) or json
  --mock               Offline demo mode with fixture data (no API key)
  --telegram           Optionally send the draft to a private Telegram review chat
  --help               Show this help text
`.trim();
  console.log(help);
}

export async function loadDotEnv(filePath = path.resolve(process.cwd(), ".env")): Promise<void> {
  try {
    const raw = await readFile(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
      if (!match) continue;
      const key = match[1]!;
      if (process.env[key] !== undefined) continue;
      let value = match[2]!;
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // .env is optional.
  }
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  await loadDotEnv();
  const args = parseArgs(argv);
  if (args.help) {
    printHelp();
    return;
  }

  if (!args.mock && !process.env.XAI_API_KEY) {
    throw new Error(
      "XAI_API_KEY is required for live runs. Use --mock for offline demo mode, or set XAI_API_KEY in your environment / .env file.",
    );
  }

  const result = await runPipeline({
    topic: args.topic,
    since: args.since,
    outDir: args.out,
    configPath: args.config,
    sourcesPath: args.sources,
    mock: args.mock,
    format: args.format,
    telegram: args.telegram,
    // JSON mode writes Markdown only when an explicit output dir is configured.
    writeOutput: args.format === "markdown" ? true : Boolean(args.out || process.env.DIGEST_OUTPUT_DIR),
  });

  if (args.format === "json") {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(renderMarkdown(result));
}

export function isCliEntrypoint(
  argv1 = process.argv[1],
  metaUrl = import.meta.url,
): boolean {
  if (!argv1) return false;
  try {
    const resolvedEntry = realpathSync(path.resolve(argv1));
    const self = realpathSync(fileURLToPath(metaUrl));
    return resolvedEntry === self;
  } catch {
    try {
      return metaUrl === pathToFileURL(path.resolve(argv1)).href;
    } catch {
      return /(?:^|[/\\])cli\.[tj]s$/.test(argv1);
    }
  }
}

if (isCliEntrypoint()) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  });
}
