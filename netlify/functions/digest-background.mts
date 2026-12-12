/**
 * Optional Netlify Background Function entrypoint (`*-background`).
 *
 * Netlify Functions v2 default export: `(req: Request) => Response`.
 * Public HTTP invocations always require `Authorization: Bearer <DIGEST_WEBHOOK_SECRET>`.
 *
 * Netlify returns HTTP 202 Accepted to the caller immediately for background
 * functions. The handler return body is not delivered to the HTTP client; check
 * function logs / `/tmp` artifacts for results.
 *
 * Always produces draft-only output. Never auto-publishes.
 */

import { runPipeline } from "../../src/pipeline/run.js";

type NetlifyContext = Record<string, unknown>;

function getBearerToken(req: Request): string | undefined {
  const raw = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (!raw) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(raw);
  return match?.[1]?.trim();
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

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export default async function digestBackground(
  req: Request,
  _context?: NetlifyContext,
): Promise<Response> {
  const expected = process.env.DIGEST_WEBHOOK_SECRET;
  if (!expected) {
    return jsonResponse(500, { error: "DIGEST_WEBHOOK_SECRET is not configured" });
  }

  const provided = getBearerToken(req);
  if (!provided || provided !== expected) {
    return jsonResponse(401, { error: "Unauthorized" });
  }

  const body = await parseBody(req);
  const topic =
    (typeof body.topic === "string" && body.topic) ||
    process.env.DIGEST_TOPIC ||
    "AI agents";
  const since =
    (typeof body.since === "string" && body.since) ||
    process.env.DIGEST_SINCE ||
    "7d";
  const mock =
    body.mock === true ||
    process.env.DIGEST_MOCK === "1" ||
    !process.env.XAI_API_KEY;

  process.env.DIGEST_SERVERLESS ??= "1";
  process.env.DIGEST_OUTPUT_DIR ??= "/tmp/grok-research-digest";

  try {
    const result = await runPipeline({
      topic,
      since,
      mock,
      format: "markdown",
      outDir: process.env.DIGEST_OUTPUT_DIR,
      telegram: process.env.DIGEST_TELEGRAM === "1",
    });

    // Note: for Netlify Background Functions the platform already returned 202 to
    // the caller. This payload is mainly for logs / local non-background invokes.
    return jsonResponse(202, {
      ok: true,
      accepted: true,
      topic: result.topic,
      mock: result.mock,
      title: result.draft.title,
      factCheckPassed: result.factCheck.passed,
      reviewPassed: result.review.passed,
      outputPath: result.outputPath,
      warnings: result.warnings,
      note:
        "Draft only. Background functions acknowledge with 202 immediately; this metadata is not the HTTP response body in production.",
    });
  } catch (error) {
    console.error("digest-background failed", error);
    // Background function failures must be rethrown so Netlify can surface/retry them.
    throw error;
  }
}
