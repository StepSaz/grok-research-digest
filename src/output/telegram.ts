/**
 * Optional draft delivery helper.
 *
 * IMPORTANT: This only sends a draft to a private review chat via the Telegram
 * Bot API when explicitly enabled. It never publishes to channels or performs
 * any auto-publishing workflow.
 */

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

export async function sendTelegramDraft(
  options: TelegramDraftOptions,
): Promise<TelegramSendResult> {
  if (!options.enabled) {
    return { sent: false, reason: "Telegram delivery not enabled" };
  }

  const botToken = options.botToken ?? process.env.TELEGRAM_BOT_TOKEN;
  const chatId = options.chatId ?? process.env.TELEGRAM_CHAT_ID;

  if (!botToken || !chatId) {
    return {
      sent: false,
      reason: "TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required when Telegram delivery is enabled",
    };
  }

  // Keep messages within Telegram's practical text limits.
  const text = [
    "Research digest draft (private review only — not published)",
    "",
    options.draftMarkdown.slice(0, 3500),
  ].join("\n");

  const fetchImpl = options.fetchImpl ?? fetch;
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
