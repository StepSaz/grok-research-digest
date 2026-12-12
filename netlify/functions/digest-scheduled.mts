/**
 * Optional scheduled digest runner (Netlify Functions v2).
 *
 * Netlify scheduled functions are not publicly invokable by URL once a schedule
 * is configured. This handler still fails closed unless DIGEST_SCHEDULE_ENABLED=1.
 *
 * Always produces draft-only output. Never auto-publishes.
 */

import { runPipeline } from "../../src/pipeline/run.js";

type NetlifyContext = Record<string, unknown>;

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function parseBody(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function isScheduledPayload(body: Record<string, unknown>): boolean {
  if (typeof body.next_run !== "string") return false;
  return !Number.isNaN(Date.parse(body.next_run));
}

export default async function digestScheduled(
  req: Request,
  _context?: NetlifyContext,
): Promise<Response> {
  if (process.env.DIGEST_SCHEDULE_ENABLED !== "1") {
    return jsonResponse(401, {
      error:
        "Scheduled digest is disabled. Set DIGEST_SCHEDULE_ENABLED=1 after enabling a Netlify schedule.",
    });
  }

  const body = await parseBody(req);
  if (!isScheduledPayload(body)) {
    return jsonResponse(400, { error: "Scheduled invocation requires a next_run timestamp" });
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

    return jsonResponse(200, {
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
    console.error("digest-scheduled failed", error);
    throw error;
  }
}
