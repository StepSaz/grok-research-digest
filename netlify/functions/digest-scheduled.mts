/**
 * Optional scheduled digest runner.
 *
 * Netlify scheduled functions are not publicly invokable by URL once a schedule
 * is configured. This handler still fails closed unless DIGEST_SCHEDULE_ENABLED=1.
 *
 * Always produces draft-only output. Never auto-publishes.
 */

import { runPipeline } from "../../src/pipeline/run.js";

type NetlifyEvent = {
  body?: string | null;
  isBase64Encoded?: boolean;
};

type NetlifyResponse = {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
};

function json(statusCode: number, payload: unknown): NetlifyResponse {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  };
}

function parseBody(event: NetlifyEvent): Record<string, unknown> {
  if (!event.body) return {};
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function isScheduledPayload(body: Record<string, unknown>): boolean {
  if (typeof body.next_run !== "string") return false;
  return !Number.isNaN(Date.parse(body.next_run));
}

export async function handler(event: NetlifyEvent): Promise<NetlifyResponse> {
  if (process.env.DIGEST_SCHEDULE_ENABLED !== "1") {
    return json(401, {
      error:
        "Scheduled digest is disabled. Set DIGEST_SCHEDULE_ENABLED=1 after enabling a Netlify schedule.",
    });
  }

  const body = parseBody(event);
  if (!isScheduledPayload(body)) {
    return json(400, { error: "Scheduled invocation requires a next_run timestamp" });
  }

  process.env.DIGEST_SERVERLESS ??= "1";
  process.env.DIGEST_OUTPUT_DIR ??= "/tmp/grok-research-digest";

  const topic = process.env.DIGEST_TOPIC || "AI agents";
  const since = process.env.DIGEST_SINCE || "7d";
  const mock = process.env.DIGEST_MOCK === "1" || !process.env.XAI_API_KEY;

  try {
    const result = await runPipeline({
      topic,
      since,
      mock,
      format: "markdown",
      outDir: process.env.DIGEST_OUTPUT_DIR,
      telegram: process.env.DIGEST_TELEGRAM === "1",
    });

    return json(200, {
      ok: true,
      topic: result.topic,
      mock: result.mock,
      title: result.draft.title,
      factCheckPassed: result.factCheck.passed,
      reviewPassed: result.review.passed,
      outputPath: result.outputPath,
      warnings: result.warnings,
      note: "Draft only. No content was auto-published.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return json(500, { ok: false, error: message });
  }
}

export default { handler };
