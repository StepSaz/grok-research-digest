import { afterEach, describe, expect, it, vi } from "vitest";
import digestBackground from "../netlify/functions/digest-background.mts";
import digestScheduled from "../netlify/functions/digest-scheduled.mts";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

function request(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Request {
  return new Request(url, {
    method: init.method ?? "POST",
    headers: init.headers,
    body: init.body,
  });
}

describe("Netlify digest auth", () => {
  it("rejects unauthenticated GET, POST, and spoofed scheduler headers", async () => {
    process.env.DIGEST_WEBHOOK_SECRET = "test-webhook-secret";
    process.env.DIGEST_MOCK = "1";
    process.env.DIGEST_TELEGRAM = "1";

    const getResponse = await digestBackground(
      request("https://example.com/.netlify/functions/digest-background", {
        method: "GET",
      }),
    );
    const postResponse = await digestBackground(
      request("https://example.com/.netlify/functions/digest-background", {
        headers: {
          "x-netlify-event": "schedule",
          "x-nf-event": "schedule",
        },
        body: JSON.stringify({ topic: "AI agents" }),
      }),
    );

    expect(getResponse.status).toBe(401);
    expect(postResponse.status).toBe(401);
  });

  it("runs the mock pipeline only with the bearer secret and defaults output under /tmp", async () => {
    process.env.DIGEST_WEBHOOK_SECRET = "test-webhook-secret";
    process.env.DIGEST_MOCK = "1";
    process.env.DIGEST_TELEGRAM = "1";
    delete process.env.XAI_API_KEY;
    delete process.env.DIGEST_OUTPUT_DIR;

    const response = await digestBackground(
      request("https://example.com/.netlify/functions/digest-background", {
        headers: { authorization: "Bearer test-webhook-secret" },
        body: JSON.stringify({ topic: "AI agents", since: "7d", mock: true }),
      }),
    );

    expect(response.status).toBe(202);
    const payload = await response.json();
    expect(payload.ok).toBe(true);
    expect(payload.note).toMatch(/202/i);
    expect(process.env.DIGEST_OUTPUT_DIR).toBe("/tmp/grok-research-digest");
  });

  it("rethrows pipeline failures from the background function", async () => {
    process.env.DIGEST_WEBHOOK_SECRET = "test-webhook-secret";
    process.env.DIGEST_MOCK = "1";
    process.env.DIGEST_TOPIC = "";

    const boom = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // Force failure by pointing at a missing config override.
    process.env.DIGEST_PIPELINE_CONFIG = "/tmp/definitely-missing-pipeline.json";

    await expect(
      digestBackground(
        request("https://example.com/.netlify/functions/digest-background", {
          headers: { authorization: "Bearer test-webhook-secret" },
          body: JSON.stringify({ topic: "AI agents", mock: true }),
        }),
      ),
    ).rejects.toThrow();

    expect(boom).toHaveBeenCalled();
    boom.mockRestore();
  });

  it("keeps the scheduled runner closed unless explicitly enabled", async () => {
    delete process.env.DIGEST_SCHEDULE_ENABLED;
    const denied = await digestScheduled(
      request("https://example.com/.netlify/functions/digest-scheduled", {
        body: JSON.stringify({ next_run: "2026-12-13T00:00:00.000Z" }),
      }),
    );
    expect(denied.status).toBe(401);

    process.env.DIGEST_SCHEDULE_ENABLED = "1";
    process.env.DIGEST_MOCK = "1";
    delete process.env.DIGEST_PIPELINE_CONFIG;
    const accepted = await digestScheduled(
      request("https://example.com/.netlify/functions/digest-scheduled", {
        body: JSON.stringify({ next_run: "2026-12-13T00:00:00.000Z" }),
      }),
    );
    expect(accepted.status).toBe(200);
  });
});
