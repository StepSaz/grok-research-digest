import { canonicalizeUrl, type GrokProvider } from "../providers/grok.js";
import type { PipelineConfig, SelectedTopic, SourceItem } from "./types.js";

export async function selectTopics(options: {
  topic: string;
  items: SourceItem[];
  config: PipelineConfig;
  provider: GrokProvider;
}): Promise<SelectedTopic[]> {
  const catalog = options.items.map((item) => ({
    id: item.id,
    title: item.title,
    url: item.canonicalUrl,
    summary: item.summary,
    sourceName: item.sourceName,
    kind: item.kind,
    publishedAt: item.publishedAt,
    score: item.score,
  }));

  const response = await options.provider.chat({
    model: options.config.models.select,
    temperature: options.config.temperature.select,
    json: true,
    messages: [
      {
        role: "system",
        content:
          "You rank research themes for a digest. Return JSON {\"topics\":[{\"title\",\"rationale\",\"sourceIds\",\"citations\",\"rank\"}]}. Only cite URLs from the provided catalog.",
      },
      {
        role: "user",
        content: [
          `Select up to ${options.config.limits.maxSelectedTopics} topics for: ${options.topic}`,
          "Prefer diverse, high-signal themes with concrete citations.",
          "",
          "Catalog:",
          JSON.stringify(catalog, null, 2),
        ].join("\n"),
      },
    ],
  });

  const parsed = JSON.parse(response.content) as { topics?: SelectedTopic[] };
  const topics = Array.isArray(parsed.topics) ? parsed.topics : [];
  const allowedUrls = new Set(
    options.items.map((item) => canonicalizeUrl(item.canonicalUrl || item.url)),
  );
  const allowedIds = new Set(options.items.map((item) => item.id));

  return topics
    .map((topic, index) => ({
      title: topic.title,
      rationale: topic.rationale,
      sourceIds: (topic.sourceIds ?? []).filter((id) => allowedIds.has(id)),
      citations: (topic.citations ?? [])
        .map((url) => canonicalizeUrl(url))
        .filter((url) => allowedUrls.has(url)),
      rank: topic.rank ?? index + 1,
    }))
    .filter((topic) => topic.title && topic.citations.length > 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, options.config.limits.maxSelectedTopics);
}
