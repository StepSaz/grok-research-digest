/**
 * Optional draft delivery helper.
 *
 * IMPORTANT: This only sends a draft to a private review chat via the Telegram
 * Bot API when explicitly enabled. It never publishes to channels/groups or
 * performs any auto-publishing workflow.
 */

import type { FactCheckReport } from "../pipeline/types.js";

export interface TelegramDraftOptions {
  draftMarkdown: string;
  enabled?: boolean;
  botToken?: string;
  chatId?: string;
  fetchImpl?: typeof fetch;
}

export interface TelegramSendResult {
  sent: boolean;
  reason?: string;
  messageId?: number;
}

function telegramDisabledByEnvironment(): string | undefined {
  if (process.env.VITEST === "true" || process.env.NODE_ENV === "test") {
    return "Telegram delivery is disabled while tests are running";
  }
  if (process.env.GROK_DIGEST_DISABLE_TELEGRAM === "1") {
    return "Telegram delivery disabled by GROK_DIGEST_DISABLE_TELEGRAM=1";
  }
  return undefined;
}

export async function assertPrivateTelegramChat(options: {
  botToken: string;
  chatId: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(
    `https://api.telegram.org/bot${options.botToken}/getChat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: options.chatId }),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Telegram getChat failed: HTTP ${response.status} ${body.slice(0, 300)}`);
  }

  const payload = (await response.json()) as {
    ok?: boolean;
    result?: { type?: string; title?: string; username?: string };
  };

  const chatType = payload.result?.type;
  if (chatType !== "private") {
    throw new Error(
      `Refusing Telegram delivery to non-private chat type: ${chatType ?? "unknown"}. Configure a private review chat only.`,
    );
  }
}

export async function sendTelegramDraft(
  options: TelegramDraftOptions,
): Promise<TelegramSendResult> {
  if (!options.enabled) {
    return { sent: false, reason: "Telegram delivery not enabled" };
  }

  const disabled = telegramDisabledByEnvironment();
  if (disabled) {
    return { sent: false, reason: disabled };
  }

  const botToken = options.botToken ?? process.env.TELEGRAM_BOT_TOKEN;
  const chatId = options.chatId ?? process.env.TELEGRAM_CHAT_ID;

  if (!botToken || !chatId) {
    return {
      sent: false,
      reason:
        "TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required when Telegram delivery is enabled",
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  await assertPrivateTelegramChat({
    botToken,
    chatId,
    fetchImpl,
  });

  const text = [
    "Research digest draft (private review only — not published)",
    "",
    options.draftMarkdown.slice(0, 3500),
  ].join("\n");

  const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Telegram draft send failed: HTTP ${response.status} ${body.slice(0, 300)}`);
  }

  const payload = (await response.json()) as {
    result?: { message_id?: number };
  };

  return {
    sent: true,
    messageId: payload.result?.message_id,
  };
}

export async function deliverTelegramIfAllowed(options: {
  factCheck: FactCheckReport;
  draftMarkdown: string;
  enabled: boolean;
  send?: typeof sendTelegramDraft;
}): Promise<{ sent: boolean; warning?: string }> {
  if (!options.enabled) {
    return { sent: false };
  }

  if (!options.factCheck.passed) {
    return {
      sent: false,
      warning:
        "Telegram delivery blocked because factCheck.passed is false after review/fix passes.",
    };
  }

  const send = options.send ?? sendTelegramDraft;
  const result = await send({
    draftMarkdown: options.draftMarkdown,
    enabled: true,
  });

  if (!result.sent) {
    return {
      sent: false,
      warning: result.reason
        ? `Telegram delivery skipped: ${result.reason}`
        : "Telegram delivery skipped",
    };
  }

  return { sent: true };
}
