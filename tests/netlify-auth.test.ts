import { afterEach, describe, expect, it } from "vitest";
import { handler as backgroundHandler } from "../netlify/functions/digest-background.mts";
import { handler as scheduledHandler } from "../netlify/functions/digest-scheduled.mts";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("Netlify digest auth", () => {
  it("rejects unauthenticated GET, POST, and spoofed scheduler headers", async () => {
    process.env.DIGEST_WEBHOOK_SECRET = "test-webhook-secret";
    process.env.DIGEST_MOCK = "1";
    process.env.DIGEST_TELEGRAM = "1";

    const getResponse = await backgroundHandler({ httpMethod: "GET", headers: {} });
    const postResponse = await backgroundHandler({
      httpMethod: "POST",
      headers: { "x-netlify-event": "schedule", "x-nf-event": "schedule" },
      body: JSON.stringify({ topic: "AI agents" }),
    });

    expect(getResponse.statusCode).toBe(401);
    expect(postResponse.statusCode).toBe(401);
  });

  it("runs the mock pipeline only with the bearer secret and defaults output under /tmp", async () => {
    process.env.DIGEST_WEBHOOK_SECRET = "test-webhook-secret";
    process.env.DIGEST_MOCK = "1";
    process.env.DIGEST_TELEGRAM = "1";
    delete process.env.XAI_API_KEY;
    delete process.env.DIGEST_OUTPUT_DIR;

    const response = await backgroundHandler({
      httpMethod: "POST",
      headers: { authorization: "Bearer test-webhook-secret" },
      body: JSON.stringify({ topic: "AI agents", since: "7d", mock: true }),
    });

    expect(response.statusCode).toBe(202);
    const payload = JSON.parse(response.body);
    expect(payload.ok).toBe(true);
    expect(payload.note).toMatch(/202/i);
    expect(process.env.DIGEST_OUTPUT_DIR).toBe("/tmp/grok-research-digest");
  });

  it("keeps the scheduled runner closed unless explicitly enabled", async () => {
    delete process.env.DIGEST_SCHEDULE_ENABLED;
    const denied = await scheduledHandler({
      body: JSON.stringify({ next_run: "2026-12-13T00:00:00.000Z" }),
    });
    expect(denied.statusCode).toBe(401);

    process.env.DIGEST_SCHEDULE_ENABLED = "1";
    process.env.DIGEST_MOCK = "1";
    const accepted = await scheduledHandler({
      body: JSON.stringify({ next_run: "2026-12-13T00:00:00.000Z" }),
    });
    expect(accepted.statusCode).toBe(200);
  });
});
