import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { PipelineResult } from "../pipeline/types.js";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export function renderMarkdown(result: PipelineResult): string {
  const lines: string[] = [];
  lines.push(`# ${result.draft.title}`);
  lines.push("");
  lines.push(`> ${result.draft.summary}`);
  lines.push("");
  lines.push(`- Topic: ${result.topic}`);
  lines.push(`- Window: since ${result.since}`);
  lines.push(`- Generated: ${result.draft.generatedAt}`);
  lines.push(`- Mode: ${result.mock ? "mock" : "live"}`);
  lines.push("");
  lines.push(result.draft.body.trim());
  lines.push("");
  lines.push("## Selected themes");
  lines.push("");
  for (const topic of result.topics) {
    lines.push(`### ${topic.rank}. ${topic.title}`);
    lines.push("");
    lines.push(topic.rationale);
    lines.push("");
    for (const citation of topic.citations) {
      lines.push(`- ${citation}`);
    }
    lines.push("");
  }

  lines.push("## Source appendix");
  lines.push("");
  for (const item of result.items) {
    lines.push(
      `- [${item.title}](${item.canonicalUrl}) — ${item.sourceName} (${item.kind}, ${item.publishedAt.slice(0, 10)})`,
    );
  }
  lines.push("");
  lines.push("## Validation summary");
  lines.push("");
  lines.push(`- Passed: ${result.factCheck.passed ? "yes" : "no"}`);
  lines.push(`- Verified links: ${result.factCheck.linkCount}`);
  lines.push(`- Character count: ${result.factCheck.charCount}`);
  lines.push(`- Within date window: ${result.factCheck.withinDateWindow ? "yes" : "no"}`);
  lines.push(`- Review passed: ${result.review.passed ? "yes" : "no"}`);
  lines.push(`- Review summary: ${result.review.summary || "(none)"}`);
  lines.push("");

  if (result.factCheck.issues.length > 0) {
    lines.push("### Validator issues");
    lines.push("");
    for (const issue of result.factCheck.issues) {
      lines.push(`- \`${issue.code}\` (${issue.severity}): ${issue.message}`);
    }
    lines.push("");
  }

  if (result.review.issues.length > 0) {
    lines.push("### Review issues");
    lines.push("");
    for (const issue of result.review.issues) {
      lines.push(`- \`${issue.code}\` (${issue.severity}): ${issue.message}`);
    }
    lines.push("");
  }

  lines.push("---");
  lines.push("");
  lines.push("_Draft only. This pipeline never auto-publishes content._");
  lines.push("");
  return lines.join("\n");
}

export async function writeMarkdownDigest(options: {
  result: PipelineResult;
  outDir: string;
  filename?: string;
}): Promise<string> {
  const stamp = options.result.draft.generatedAt.slice(0, 10);
  const filename =
    options.filename ?? `${stamp}-${slugify(options.result.topic) || "digest"}.md`;
  const filePath = path.join(options.outDir, filename);
  await writeFile(filePath, renderMarkdown(options.result), "utf8");
  return filePath;
}
