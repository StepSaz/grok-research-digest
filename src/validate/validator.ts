import type {
  DateWindow,
  DigestDraft,
  FactCheckReport,
  PipelineConfig,
  SourceItem,
  ValidationIssue,
} from "../pipeline/types.js";
import { canonicalizeUrl } from "../providers/grok.js";

const URL_RE = /https?:\/\/[^\s)\]>"']+/gi;

export function extractUrls(text: string): string[] {
  const matches = text.match(URL_RE) ?? [];
  return [...new Set(matches.map((url) => url.replace(/[.,;:!?]+$/, "")))];
}

export function validateDraft(options: {
  draft: DigestDraft;
  items: SourceItem[];
  window: DateWindow;
  config: PipelineConfig;
}): FactCheckReport {
  const issues: ValidationIssue[] = [];
  const pool = new Set(options.items.map((item) => canonicalizeUrl(item.canonicalUrl || item.url)));
  const draftText = [options.draft.body, options.draft.summary, ...options.draft.citations].join(
    "\n",
  );
  const foundUrls = extractUrls(draftText);
  const verifiedUrls: string[] = [];
  const rejectedUrls: string[] = [];

  for (const url of foundUrls) {
    const canonical = canonicalizeUrl(url);
    if (pool.has(canonical)) {
      verifiedUrls.push(canonical);
    } else {
      rejectedUrls.push(url);
      issues.push({
        code: "hallucinated_url",
        severity: "error",
        message: `URL is not present in the gathered source pool: ${url}`,
      });
    }
  }

  for (const citation of options.draft.citations) {
    const canonical = canonicalizeUrl(citation);
    if (!pool.has(canonical) && !rejectedUrls.includes(citation)) {
      rejectedUrls.push(citation);
      issues.push({
        code: "hallucinated_citation",
        severity: "error",
        message: `Citation is not present in the gathered source pool: ${citation}`,
      });
    }
  }

  const linkCount = verifiedUrls.length;
  if (linkCount < options.config.limits.minLinks) {
    issues.push({
      code: "missing_links",
      severity: "error",
      message: `Expected at least ${options.config.limits.minLinks} verified links, found ${linkCount}.`,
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
    const published = new Date(item.publishedAt);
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
    verifiedUrls: [...new Set(verifiedUrls)],
    rejectedUrls: [...new Set(rejectedUrls)],
    charCount,
    linkCount,
    withinDateWindow,
  };
}
