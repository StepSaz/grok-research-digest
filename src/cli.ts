#!/usr/bin/env node
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runPipeline } from "./pipeline/run.js";
import { renderMarkdown, writeMarkdownDigest } from "./output/markdown.js";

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

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  if (!args.mock && !process.env.XAI_API_KEY) {
    throw new Error(
      "XAI_API_KEY is required for live runs. Use --mock for offline demo mode, or set XAI_API_KEY in your environment.",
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
  });

  if (args.format === "json") {
    const outDir = args.out ?? process.env.DIGEST_OUTPUT_DIR ?? path.resolve("output");
    // Still persist Markdown for convenience unless the caller only wants stdout JSON.
    await writeMarkdownDigest({ result, outDir });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(renderMarkdown(result));
}

function isCliEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(path.resolve(entry)).href;
  } catch {
    return /(?:^|[/\\])cli\.[tj]s$/.test(entry);
  }
}

if (isCliEntrypoint()) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  });
}

export { main };
