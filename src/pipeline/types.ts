export type SourceKind = "rss" | "hn" | "web" | "x" | "fixture";

export interface SourceItem {
  id: string;
  title: string;
  url: string;
  canonicalUrl: string;
  publishedAt: string;
  /** True when the source had no reliable publication date. */
  dateUnknown?: boolean;
  summary?: string;
  sourceName: string;
  kind: SourceKind;
  score?: number;
  tags?: string[];
}

export interface SelectedTopic {
  title: string;
  rationale: string;
  sourceIds: string[];
  citations: string[];
  rank: number;
}

export interface DraftSection {
  heading: string;
  body: string;
  citations: string[];
}

export interface DigestDraft {
  title: string;
  summary: string;
  body: string;
  sections: DraftSection[];
  citations: string[];
  topic: string;
  generatedAt: string;
}

export type ReviewSeverity = "info" | "warning" | "error";

export interface ReviewIssue {
  code: string;
  severity: ReviewSeverity;
  message: string;
  suggestion?: string;
}

export interface ReviewFeedback {
  passed: boolean;
  clarityScore: number;
  issues: ReviewIssue[];
  summary: string;
}

export interface ValidationIssue {
  code: string;
  severity: ReviewSeverity;
  message: string;
}

export interface FactCheckReport {
  passed: boolean;
  issues: ValidationIssue[];
  verifiedUrls: string[];
  rejectedUrls: string[];
  charCount: number;
  linkCount: number;
  withinDateWindow: boolean;
}

export interface PipelineConfig {
  models: {
    select: string;
    draft: string;
    review: string;
    fix: string;
    search: string;
  };
  temperature: {
    select: number;
    draft: number;
    review: number;
    fix: number;
    search: number;
  };
  limits: {
    maxGatherItems: number;
    maxSelectedTopics: number;
    maxDraftChars: number;
    minLinks: number;
    reviewPasses: number;
    maxFixPasses: number;
  };
  search: {
    mode: "auto" | "on" | "off";
    sources: Array<"web" | "x" | "news">;
    maxSearchResults: number;
    returnCitations: boolean;
  };
  hn: {
    minPoints: number;
    hitsPerPage: number;
  };
}

export interface SourcesConfig {
  rss: Array<{
    id: string;
    name: string;
    url: string;
    tags?: string[];
  }>;
  hnQueries: Array<{
    id: string;
    query: string;
    tags?: string[];
  }>;
}

export interface DateWindow {
  since: Date;
  until: Date;
}

export interface PipelineResult {
  topic: string;
  since: string;
  items: SourceItem[];
  topics: SelectedTopic[];
  draft: DigestDraft;
  review: ReviewFeedback;
  factCheck: FactCheckReport;
  mock: boolean;
  warnings: string[];
  outputPath?: string;
}

export interface RunOptions {
  topic: string;
  since: string;
  outDir?: string;
  configPath?: string;
  sourcesPath?: string;
  mock?: boolean;
  format?: "markdown" | "json";
  telegram?: boolean;
  /** When false, skip writing Markdown to disk. */
  writeOutput?: boolean;
  /** Injectable Telegram sender for tests. */
  telegramSender?: (options: {
    draftMarkdown: string;
    enabled?: boolean;
    botToken?: string;
    chatId?: string;
    fetchImpl?: typeof fetch;
  }) => Promise<{ sent: boolean; reason?: string; messageId?: number }>;
  /** Injectable Grok provider for tests. */
  provider?: import("../providers/grok.js").GrokProvider;
}
