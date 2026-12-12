import path from "node:path";
import { MOCK_SOURCE_ITEMS } from "../fixtures/mock-sources.js";
import { renderMarkdown, writeMarkdownDigest } from "../output/markdown.js";
import { sendTelegramDraft } from "../output/telegram.js";
import { createGrokProvider } from "../providers/grok.js";
import { defaultOutputDir, loadPipelineConfig, loadSourcesConfig } from "../util/config.js";
import { parseSince } from "../util/time.js";
import { validateDraft } from "../validate/validator.js";
import { draftDigest } from "./draft.js";
import { fixDraft } from "./fix.js";
import { gatherSources } from "./gather.js";
import { reviewDraft } from "./review.js";
import { selectTopics } from "./select.js";
import type { PipelineResult, RunOptions } from "./types.js";

export async function runPipeline(options: RunOptions): Promise<PipelineResult> {
  const mock = Boolean(options.mock);
  const window = parseSince(options.since);
  const config = await loadPipelineConfig(options.configPath);
  const sources = await loadSourcesConfig(options.sourcesPath);
  const warnings: string[] = [];

  const provider = createGrokProvider({
    mock,
    apiKey: process.env.XAI_API_KEY,
    baseUrl: process.env.XAI_BASE_URL,
    fixtureItems: MOCK_SOURCE_ITEMS,
  });

  const gathered = await gatherSources({
    topic: options.topic,
    window,
    config,
    sources,
    provider,
    mock,
  });
  warnings.push(...gathered.warnings);
  const items = gathered.items;

  if (items.length === 0) {
    throw new Error(
      `No sources gathered for the requested topic and date window.${
        warnings.length ? ` Warnings: ${warnings.join("; ")}` : ""
      }`,
    );
  }

  const topics = await selectTopics({
    topic: options.topic,
    items,
    config,
    provider,
  });

  let draft = await draftDigest({
    topic: options.topic,
    items,
    topics,
    config,
    provider,
  });

  const validationWindow = mock
    ? { since: new Date("2026-01-01T00:00:00.000Z"), until: new Date("2026-12-31T23:59:59.000Z") }
    : window;

  let review = await reviewDraft({
    draft,
    items,
    topics,
    config,
    provider,
  });

  let factCheck = validateDraft({
    draft,
    items,
    topics,
    window: validationWindow,
    config,
  });

  const reviewPasses = Math.max(1, config.limits.reviewPasses);
  let fixPassesUsed = 0;

  for (let reviewPass = 0; reviewPass < reviewPasses; reviewPass += 1) {
    if (reviewPass > 0) {
      review = await reviewDraft({
        draft,
        items,
        topics,
        config,
        provider,
      });
      factCheck = validateDraft({
        draft,
        items,
        topics,
        window: validationWindow,
        config,
      });
    }

    if (review.passed && factCheck.passed) break;
    if (fixPassesUsed >= config.limits.maxFixPasses) break;

    draft = await fixDraft({
      draft,
      items,
      review,
      factCheck,
      config,
      provider,
    });
    fixPassesUsed += 1;

    review = await reviewDraft({
      draft,
      items,
      topics,
      config,
      provider,
    });
    factCheck = validateDraft({
      draft,
      items,
      topics,
      window: validationWindow,
      config,
    });
  }

  const result: PipelineResult = {
    topic: options.topic,
    since: options.since,
    items,
    topics,
    draft,
    review,
    factCheck,
    mock,
    warnings,
  };

  const shouldWrite =
    options.writeOutput !== false &&
    (options.format !== "json" || Boolean(options.outDir || process.env.DIGEST_OUTPUT_DIR));

  if (shouldWrite) {
    const outDir = options.outDir ?? defaultOutputDir();
    result.outputPath = await writeMarkdownDigest({
      result,
      outDir,
      now: new Date(),
    });
  }

  if (options.telegram) {
    if (!factCheck.passed) {
      warnings.push(
        "Telegram delivery blocked because factCheck.passed is false after review/fix passes.",
      );
      result.warnings = warnings;
    } else {
      const telegramResult = await sendTelegramDraft({
        draftMarkdown: renderMarkdown(result),
        enabled: true,
      });
      if (!telegramResult.sent && telegramResult.reason) {
        warnings.push(`Telegram delivery skipped: ${telegramResult.reason}`);
        result.warnings = warnings;
      }
    }
  }

  return result;
}

export function resolveCliOutputDir(out?: string): string {
  return out ?? process.env.DIGEST_OUTPUT_DIR ?? path.resolve(process.cwd(), "output");
}
