import { canonicalizeUrl, type GrokProvider } from "../providers/grok.js";
import type { DigestDraft, PipelineConfig, SelectedTopic, SourceItem } from "./types.js";

function parseDraft(content: string, topic: string, fallbackCitations: string[]): DigestDraft {
  const parsed = JSON.parse(content) as Partial<DigestDraft>;
  const citations = (
    Array.isArray(parsed.citations)
      ? parsed.citations.filter((c): c is string => typeof c === "string")
      : fallbackCitations
  ).map((url) => canonicalizeUrl(url));

  return {
    title: parsed.title ?? `Research digest: ${topic}`,
    summary: parsed.summary ?? "",
    body: parsed.body ?? "",
    sections: Array.isArray(parsed.sections) ? parsed.sections : [],
    citations,
    topic,
    generatedAt: parsed.generatedAt ?? new Date().toISOString(),
  };
}

export async function draftDigest(options: {
  topic: string;
  items: SourceItem[];
  topics: SelectedTopic[];
  config: PipelineConfig;
  provider: GrokProvider;
}): Promise<DigestDraft> {
  const sourcePack = options.items.map((item) => ({
    id: item.id,
    title: item.title,
    url: item.canonicalUrl,
    summary: item.summary,
    sourceName: item.sourceName,
    publishedAt: item.publishedAt,
  }));

  const response = await options.provider.chat({
    model: options.config.models.draft,
    temperature: options.config.temperature.draft,
    json: true,
    messages: [
      {
        role: "system",
        content: [
          "You write concise research digests for human review.",
          "Ground every claim in the provided sources.",
          "Never invent URLs. Only use URLs from the source pack.",
          "Return JSON with keys: title, summary, body, sections, citations, topic, generatedAt.",
          "Body should be Markdown suitable for creators and researchers.",
        ].join(" "),
      },
      {
        role: "user",
        content: [
          `Topic: ${options.topic}`,
          `Max chars: ${options.config.limits.maxDraftChars}`,
          "",
          "Selected themes:",
          JSON.stringify(options.topics, null, 2),
          "",
          "Source pack:",
          JSON.stringify(sourcePack, null, 2),
        ].join("\n"),
      },
    ],
  });

  const fallbackCitations = options.topics.flatMap((t) => t.citations).slice(0, 8);
  return parseDraft(response.content, options.topic, fallbackCitations);
}
