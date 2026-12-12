import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PipelineConfig, SourcesConfig } from "../pipeline/types.js";

// Resolve from package root so defaults work for both `src/` (tsx) and `dist/` (tsc).
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DEFAULT_PIPELINE_CONFIG_PATH = path.join(
  packageRoot,
  "src/config/pipeline.json",
);
export const DEFAULT_SOURCES_CONFIG_PATH = path.join(
  packageRoot,
  "src/config/sources.json",
);

export async function loadJsonFile<T>(filePath: string): Promise<T> {
  const raw = await readFile(filePath, "utf8");
  return JSON.parse(raw) as T;
}

export async function loadPipelineConfig(configPath?: string): Promise<PipelineConfig> {
  const resolved = configPath
    ? path.resolve(configPath)
    : process.env.DIGEST_PIPELINE_CONFIG
      ? path.resolve(process.env.DIGEST_PIPELINE_CONFIG)
      : DEFAULT_PIPELINE_CONFIG_PATH;

  const config = await loadJsonFile<PipelineConfig>(resolved);
  return applyEnvOverrides(config);
}

export async function loadSourcesConfig(sourcesPath?: string): Promise<SourcesConfig> {
  const resolved = sourcesPath
    ? path.resolve(sourcesPath)
    : process.env.DIGEST_SOURCES_CONFIG
      ? path.resolve(process.env.DIGEST_SOURCES_CONFIG)
      : DEFAULT_SOURCES_CONFIG_PATH;
  return loadJsonFile<SourcesConfig>(resolved);
}

function applyEnvOverrides(config: PipelineConfig): PipelineConfig {
  const next: PipelineConfig = structuredClone(config);

  if (process.env.GROK_MODEL_SELECT) next.models.select = process.env.GROK_MODEL_SELECT;
  if (process.env.GROK_MODEL_DRAFT) next.models.draft = process.env.GROK_MODEL_DRAFT;
  if (process.env.GROK_MODEL_REVIEW) next.models.review = process.env.GROK_MODEL_REVIEW;
  if (process.env.GROK_MODEL_FIX) next.models.fix = process.env.GROK_MODEL_FIX;
  if (process.env.GROK_MODEL_SEARCH) next.models.search = process.env.GROK_MODEL_SEARCH;

  if (process.env.DIGEST_MAX_TOPICS) {
    next.limits.maxSelectedTopics = Number(process.env.DIGEST_MAX_TOPICS);
  }
  if (process.env.DIGEST_MAX_ITEMS) {
    next.limits.maxGatherItems = Number(process.env.DIGEST_MAX_ITEMS);
  }
  if (process.env.DIGEST_REVIEW_PASSES) {
    next.limits.reviewPasses = Number(process.env.DIGEST_REVIEW_PASSES);
  }

  return next;
}
