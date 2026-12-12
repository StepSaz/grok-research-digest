import type { GrokProvider } from "../providers/grok.js";
import type {
  DigestDraft,
  PipelineConfig,
  ReviewFeedback,
  SelectedTopic,
  SourceItem,
} from "./types.js";

export async function reviewDraft(options: {
  draft: DigestDraft;
  items: SourceItem[];
  topics: SelectedTopic[];
  config: PipelineConfig;
  provider: GrokProvider;
}): Promise<ReviewFeedback> {
  const response = await options.provider.chat({
    model: options.config.models.review,
    temperature: options.config.temperature.review,
    json: true,
    messages: [
      {
        role: "system",
        content: [
          "You are a structured editorial reviewer for research digests.",
          "Check clarity, unsupported claims, missing links, and tone.",
          "Return JSON {\"passed\":boolean,\"clarityScore\":number,\"issues\":[{\"code\",\"severity\",\"message\",\"suggestion\"}],\"summary\":string}.",
          "Severity must be info|warning|error. Fail when unsupported claims or missing critical links exist.",
        ].join(" "),
      },
      {
        role: "user",
        content: [
          "Review this draft against the source pack.",
          "",
          "Draft:",
          JSON.stringify(options.draft, null, 2),
          "",
          "Themes:",
          JSON.stringify(options.topics, null, 2),
          "",
          "Allowed URLs:",
          JSON.stringify(options.items.map((item) => item.canonicalUrl), null, 2),
        ].join("\n"),
      },
    ],
  });

  const parsed = JSON.parse(response.content) as ReviewFeedback;
  return {
    passed: Boolean(parsed.passed),
    clarityScore: Number(parsed.clarityScore ?? 0),
    issues: Array.isArray(parsed.issues) ? parsed.issues : [],
    summary: parsed.summary ?? "",
  };
}
