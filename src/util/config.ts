import { readFile } from "node:fs/promises";
import path from "node:path";
import defaultPipeline from "../config/pipeline.json" with { type: "json" };
import defaultSources from "../config/sources.json" with { type: "json" };
import type { PipelineConfig, SourcesConfig } from "../pipeline/types.js";

export async function loadJsonFile<T>(filePath: string): Promise<T> {
  const raw = await readFile(filePath, "utf8");
  return JSON.parse(raw) as T;
}

export async function loadPipelineConfig(configPath?: string): Promise<PipelineConfig> {
  const override =
    configPath ??
    (process.env.DIGEST_PIPELINE_CONFIG
      ? path.resolve(process.env.DIGEST_PIPELINE_CONFIG)
      : undefined);

  const config = override
    ? await loadJsonFile<PipelineConfig>(path.resolve(override))
    : (structuredClone(defaultPipeline) as PipelineConfig);

  return applyEnvOverrides(config);
}

export async function loadSourcesConfig(sourcesPath?: string): Promise<SourcesConfig> {
  const override =
    sourcesPath ??
    (process.env.DIGEST_SOURCES_CONFIG
      ? path.resolve(process.env.DIGEST_SOURCES_CONFIG)
      : undefined);

  if (override) {
    return loadJsonFile<SourcesConfig>(path.resolve(override));
  }

  return structuredClone(defaultSources) as SourcesConfig;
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
  if (process.env.DIGEST_MAX_FIX_PASSES) {
    next.limits.maxFixPasses = Number(process.env.DIGEST_MAX_FIX_PASSES);
  }

  return next;
}

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.NETLIFY ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT ||
      process.env.DIGEST_SERVERLESS === "1",
  );
}

export function defaultOutputDir(): string {
  if (process.env.DIGEST_OUTPUT_DIR) return process.env.DIGEST_OUTPUT_DIR;
  if (isServerlessRuntime()) return "/tmp/grok-research-digest";
  return path.resolve(process.cwd(), "output");
}
