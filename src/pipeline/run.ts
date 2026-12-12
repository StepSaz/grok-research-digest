import path from "node:path";
import { MOCK_SOURCE_ITEMS } from "../fixtures/mock-sources.js";
import { renderMarkdown, writeMarkdownDigest } from "../output/markdown.js";
import {
  deliverTelegramIfAllowed,
  sendTelegramDraft,
  type TelegramDraftOptions,
  type TelegramSendResult,
} from "../output/telegram.js";
import { createGrokProvider } from "../providers/grok.js";
import { defaultOutputDir, loadPipelineConfig, loadSourcesConfig } from "../util/config.js";
import { parseSince } from "../util/time.js";
import { validateDraft } from "../validate/validator.js";
import { draftDigest } from "./draft.js";
import { fixDraft } from "./fix.js";
import { gatherSources } from "./gather.js";
import { reviewDraft } from "./review.js";
import { selectTopics } from "./select.js";
import type { FactCheckReport, PipelineResult, RunOptions } from "./types.js";

export type TelegramSender = (
  options: TelegramDraftOptions,
) => Promise<TelegramSendResult>;

export async function runPipeline(options: RunOptions): Promise<PipelineResult> {
  const mock = Boolean(options.mock);
  const window = parseSince(options.since);
  const config = await loadPipelineConfig(options.configPath);
  const sources = await loadSourcesConfig(options.sourcesPath);
  const warnings: string[] = [];

  const provider =
    options.provider ??
    createGrokProvider({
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

  const runValidate = (currentDraft: typeof draft, reviewSummary: string): FactCheckReport =>
    validateDraft({
      draft: currentDraft,
      items,
      topics,
      review: { summary: reviewSummary },
      warnings,
      window: validationWindow,
      config,
    });

  // One paid review for the initial draft — never re-review an unchanged draft.
  let review = await reviewDraft({
    draft,
    items,
    topics,
    config,
    provider,
  });
  let factCheck = runValidate(draft, review.summary);

  // Drive fixes by maxFixPasses (not capped by reviewPasses=1).
  // Each changed draft gets exactly one follow-up review — never re-review an unchanged draft.
  // reviewPasses is a review-budget floor: at least initial + one review per allowed fix.
  const reviewBudget = Math.max(
    config.limits.reviewPasses,
    config.limits.maxFixPasses + 1,
  );
  let reviewsUsed = 1;

  for (
    let fixPass = 0;
    fixPass < config.limits.maxFixPasses && (!review.passed || !factCheck.passed);
    fixPass += 1
  ) {
    draft = await fixDraft({
      draft,
      items,
      review,
      factCheck,
      config,
      provider,
    });
    if (reviewsUsed >= reviewBudget) {
      factCheck = runValidate(draft, review.summary);
      break;
    }
    review = await reviewDraft({
      draft,
      items,
      topics,
      config,
      provider,
    });
    reviewsUsed += 1;
    factCheck = runValidate(draft, review.summary);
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

  // Final scan of the rendered Markdown (includes review.summary / metadata) before write/send.
  const rendered = renderMarkdown(result);
  factCheck = validateDraft({
    draft,
    items,
    topics,
    review,
    warnings,
    window: validationWindow,
    config,
    renderedMarkdown: rendered,
  });
  result.factCheck = factCheck;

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
    const delivery = await deliverTelegramIfAllowed({
      factCheck,
      draftMarkdown: renderMarkdown(result),
      enabled: true,
      send: options.telegramSender ?? sendTelegramDraft,
    });
    if (delivery.warning) {
      warnings.push(delivery.warning);
      result.warnings = warnings;
    }
  }

  return result;
}

export function resolveCliOutputDir(out?: string): string {
  return out ?? process.env.DIGEST_OUTPUT_DIR ?? path.resolve(process.cwd(), "output");
}
