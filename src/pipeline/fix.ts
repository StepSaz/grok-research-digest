import { canonicalizeUrl, type GrokProvider } from "../providers/grok.js";
import type {
  DigestDraft,
  FactCheckReport,
  PipelineConfig,
  ReviewFeedback,
  SourceItem,
} from "./types.js";

export async function fixDraft(options: {
  draft: DigestDraft;
  items: SourceItem[];
  review: ReviewFeedback;
  factCheck: FactCheckReport;
  config: PipelineConfig;
  provider: GrokProvider;
}): Promise<DigestDraft> {
  const allowedUrls = options.items.map((item) =>
    canonicalizeUrl(item.canonicalUrl || item.url),
  );

  const response = await options.provider.chat({
    model: options.config.models.fix,
    temperature: options.config.temperature.fix,
    json: true,
    messages: [
      {
        role: "system",
        content: [
          "You rewrite research digests to address review and validator issues.",
          "Preserve verified URLs. Never invent new URLs.",
          "Only use URLs from the allowed list.",
          "Return JSON with keys: title, summary, body, sections, citations, topic, generatedAt.",
        ].join(" "),
      },
      {
        role: "user",
        content: [
          "Rewrite this draft.",
          "",
          "Current draft:",
          JSON.stringify(options.draft, null, 2),
          "",
          "Review feedback:",
          JSON.stringify(options.review, null, 2),
          "",
          "Fact-check report:",
          JSON.stringify(options.factCheck, null, 2),
          "",
          "Allowed URLs:",
          JSON.stringify(allowedUrls, null, 2),
          "",
          "Fix instructions: remove rejected URLs, strengthen citations, keep the draft concise.",
        ].join("\n"),
      },
    ],
  });

  const parsed = JSON.parse(response.content) as Partial<DigestDraft>;
  const allowed = new Set(allowedUrls);
  const citations = (parsed.citations ?? options.draft.citations)
    .map((url) => canonicalizeUrl(url))
    .filter((url) => allowed.has(url));

  return {
    title: parsed.title ?? options.draft.title,
    summary: parsed.summary ?? options.draft.summary,
    body: parsed.body ?? options.draft.body,
    sections: Array.isArray(parsed.sections) ? parsed.sections : options.draft.sections,
    citations,
    topic: options.draft.topic,
    generatedAt: new Date().toISOString(),
  };
}
