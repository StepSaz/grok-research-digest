/**
 * Optional Netlify Background Function entrypoint (`*-background`).
 *
 * Public HTTP invocations always require `Authorization: Bearer <DIGEST_WEBHOOK_SECRET>`.
 *
 * Netlify returns HTTP 202 Accepted to the caller immediately for background
 * functions. The handler return body is not delivered to the HTTP client; check
 * function logs / `/tmp` artifacts for results.
 *
 * Always produces draft-only output. Never auto-publishes.
 */

import { runPipeline } from "../../src/pipeline/run.js";

type NetlifyEvent = {
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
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

function getBearerToken(headers: Record<string, string | undefined> = {}): string | undefined {
  const raw = headers.authorization ?? headers.Authorization;
  if (!raw) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(raw);
  return match?.[1]?.trim();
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

function authorize(event: NetlifyEvent): NetlifyResponse | undefined {
  const expected = process.env.DIGEST_WEBHOOK_SECRET;
  if (!expected) {
    return json(500, { error: "DIGEST_WEBHOOK_SECRET is not configured" });
  }

  const provided = getBearerToken(event.headers);
  if (!provided || provided !== expected) {
    return json(401, { error: "Unauthorized" });
  }

  return undefined;
}

export async function handler(event: NetlifyEvent): Promise<NetlifyResponse> {
  const denied = authorize(event);
  if (denied) return denied;

  const body = parseBody(event);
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

  // Serverless filesystem is ephemeral; default under /tmp unless overridden.
  process.env.DIGEST_SERVERLESS ??= "1";
  process.env.DIGEST_OUTPUT_DIR ??= "/tmp/grok-research-digest";

  try {
    const result = await runPipeline({
      topic,
      since,
      mock,
      format: "markdown",
      outDir: process.env.DIGEST_OUTPUT_DIR,
      // Only deliver when explicitly enabled AND validation passed (enforced in runPipeline).
      telegram: process.env.DIGEST_TELEGRAM === "1",
    });

    // Note: for Netlify Background Functions the platform already returned 202 to
    // the caller. This payload is mainly for logs / local non-background invokes.
    return json(202, {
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
    const message = error instanceof Error ? error.message : String(error);
    return json(500, { ok: false, error: message });
  }
}

export default { handler };
