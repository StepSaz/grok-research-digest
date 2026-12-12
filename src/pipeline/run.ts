import { mkdir } from "node:fs/promises";
import path from "node:path";
import { MOCK_SOURCE_ITEMS } from "../fixtures/mock-sources.js";
import { renderMarkdown, writeMarkdownDigest } from "../output/markdown.js";
import { sendTelegramDraft } from "../output/telegram.js";
import { createGrokProvider } from "../providers/grok.js";
import { loadPipelineConfig, loadSourcesConfig } from "../util/config.js";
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

  const provider = createGrokProvider({
    mock,
    apiKey: process.env.XAI_API_KEY,
    baseUrl: process.env.XAI_BASE_URL,
    fixtureItems: MOCK_SOURCE_ITEMS,
  });

  const items = await gatherSources({
    topic: options.topic,
    window,
    config,
    sources,
    provider,
    mock,
  });

  if (items.length === 0) {
    throw new Error("No sources gathered for the requested topic and date window.");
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
    window: mock
      ? { since: new Date("2026-01-01T00:00:00.000Z"), until: new Date("2026-12-31T23:59:59.000Z") }
      : window,
    config,
  });

  let passes = 0;
  while (
    passes < config.limits.maxFixPasses &&
    (!review.passed || !factCheck.passed)
  ) {
    draft = await fixDraft({
      draft,
      items,
      review,
      factCheck,
      config,
      provider,
    });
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
      window: mock
        ? { since: new Date("2026-01-01T00:00:00.000Z"), until: new Date("2026-12-31T23:59:59.000Z") }
        : window,
      config,
    });
    passes += 1;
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
  };

  const outDir =
    options.outDir ??
    process.env.DIGEST_OUTPUT_DIR ??
    path.resolve(process.cwd(), "output");

  if (options.format !== "json") {
    await mkdir(outDir, { recursive: true });
    await writeMarkdownDigest({
      result,
      outDir,
    });
  }

  if (options.telegram) {
    await sendTelegramDraft({
      draftMarkdown: renderMarkdown(result),
      enabled: true,
    });
  }

  return result;
}
