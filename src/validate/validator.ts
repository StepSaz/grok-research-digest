import type {
  DateWindow,
  DigestDraft,
  FactCheckReport,
  PipelineConfig,
  ReviewFeedback,
  SelectedTopic,
  SourceItem,
  ValidationIssue,
} from "../pipeline/types.js";
import { canonicalizeUrl } from "../providers/grok.js";

const URL_RE = /https?:\/\/[^\s)\]>"']+/gi;

export function extractUrls(text: string): string[] {
  const matches = text.match(URL_RE) ?? [];
  return matches.map((url) => url.replace(/[.,;:!?]+$/, ""));
}

export function extractCanonicalUrls(text: string): string[] {
  const canonicals: string[] = [];
  const seen = new Set<string>();
  for (const url of extractUrls(text)) {
    const canonical = canonicalizeUrl(url);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    canonicals.push(canonical);
  }
  return canonicals;
}

/** Draft fields that count toward minLinks / linkCount (excludes source appendix). */
export function buildDraftBodyCorpus(draft: DigestDraft): string {
  return [
    draft.title,
    draft.summary,
    draft.body,
    ...draft.sections.flatMap((section) => [section.heading, section.body]),
  ].join("\n");
}

/**
 * Full output corpus for hallucinated-URL scanning: draft, themes, review text,
 * source appendix, and optional already-rendered Markdown.
 */
export function buildValidationCorpus(options: {
  draft: DigestDraft;
  topics?: SelectedTopic[];
  items?: SourceItem[];
  review?: Pick<ReviewFeedback, "summary">;
  warnings?: string[];
}): string {
  const parts = [
    buildDraftBodyCorpus(options.draft),
    ...options.draft.citations,
  ];

  for (const topic of options.topics ?? []) {
    parts.push(topic.title, topic.rationale, ...topic.citations);
  }

  if (options.review?.summary) {
    parts.push(options.review.summary);
  }

  for (const warning of options.warnings ?? []) {
    parts.push(warning);
  }

  for (const item of options.items ?? []) {
    parts.push(item.title, item.canonicalUrl, item.url);
  }

  return parts.join("\n");
}

export function validateDraft(options: {
  draft: DigestDraft;
  items: SourceItem[];
  window: DateWindow;
  config: PipelineConfig;
  topics?: SelectedTopic[];
  review?: Pick<ReviewFeedback, "summary">;
  warnings?: string[];
  /** Final rendered Markdown (including metadata). Still scanned for unverified URLs. */
  renderedMarkdown?: string;
}): FactCheckReport {
  const issues: ValidationIssue[] = [];
  const pool = new Set(options.items.map((item) => canonicalizeUrl(item.canonicalUrl || item.url)));

  const bodyCorpus = buildDraftBodyCorpus(options.draft);
  const bodyCanonicals = extractCanonicalUrls(bodyCorpus);

  const fullCorpus =
    options.renderedMarkdown ??
    buildValidationCorpus({
      draft: options.draft,
      topics: options.topics,
      items: options.items,
      review: options.review,
      warnings: options.warnings,
    });

  const foundCanonicals = extractCanonicalUrls(fullCorpus);
  const verifiedUrls: string[] = [];
  const rejectedUrls: string[] = [];

  for (const canonical of foundCanonicals) {
    if (pool.has(canonical)) {
      verifiedUrls.push(canonical);
    } else {
      rejectedUrls.push(canonical);
      issues.push({
        code: "hallucinated_url",
        severity: "error",
        message: `URL is not present in the gathered source pool: ${canonical}`,
      });
    }
  }

  for (const citation of options.draft.citations) {
    const canonical = canonicalizeUrl(citation);
    if (!pool.has(canonical) && !rejectedUrls.includes(canonical)) {
      rejectedUrls.push(canonical);
      issues.push({
        code: "hallucinated_citation",
        severity: "error",
        message: `Citation is not present in the gathered source pool: ${citation}`,
      });
    }
  }

  // minLinks / linkCount come from draft body fields only — never the appendix.
  const bodyVerified = bodyCanonicals.filter((url) => pool.has(url));
  const linkCount = bodyVerified.length;
  if (linkCount < options.config.limits.minLinks) {
    issues.push({
      code: "missing_links",
      severity: "error",
      message: `Expected at least ${options.config.limits.minLinks} verified links in the draft body, found ${linkCount}.`,
    });
  }

  const charCount = options.draft.body.length;
  if (charCount > options.config.limits.maxDraftChars) {
    issues.push({
      code: "length_limit",
      severity: "warning",
      message: `Draft body is ${charCount} chars; limit is ${options.config.limits.maxDraftChars}.`,
    });
  }

  if (charCount < 200) {
    issues.push({
      code: "too_short",
      severity: "warning",
      message: "Draft body is shorter than expected for a research digest.",
    });
  }

  let withinDateWindow = true;
  for (const item of options.items) {
    if (item.dateUnknown || !item.publishedAt) {
      issues.push({
        code: "date_unknown",
        severity: "warning",
        message: `Source has no verified publication date: ${item.canonicalUrl}`,
      });
      continue;
    }
    const published = new Date(item.publishedAt);
    if (Number.isNaN(published.getTime())) {
      issues.push({
        code: "date_unknown",
        severity: "warning",
        message: `Source has an invalid publication date: ${item.canonicalUrl}`,
      });
      continue;
    }
    if (published < options.window.since || published > options.window.until) {
      withinDateWindow = false;
      issues.push({
        code: "date_window",
        severity: "warning",
        message: `Source outside date window: ${item.canonicalUrl}`,
      });
    }
  }

  const hasError = issues.some((issue) => issue.severity === "error");

  return {
    passed: !hasError,
    issues,
    verifiedUrls: bodyVerified,
    rejectedUrls: [...new Set(rejectedUrls)],
    charCount,
    linkCount,
    withinDateWindow,
  };
}
