// Thin client for the Telegram Bot API, plus the webhook secret.
import "@tanstack/react-start/server-only";

import { createHash } from "node:crypto";

/**
 * Call a Bot API method. Returns the `result`, or null on any failure — a bot
 * message that didn't go through must never break scoring.
 */
export async function tg<T = unknown>(
  method: string,
  payload: Record<string, unknown>,
): Promise<T | null> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.error("[tg] TELEGRAM_BOT_TOKEN is not set");
    return null;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!body.ok) {
      console.error(`[tg] ${method} failed: ${body.description ?? res.status}`);
      return null;
    }
    return body.result ?? null;
  } catch (err) {
    console.error(`[tg] ${method} failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * Telegram sends this back in a header with every update, which is how the
 * webhook knows the call is really from Telegram. TELEGRAM_WEBHOOK_SECRET if
 * set; otherwise derived from the bot token, so there is nothing to configure.
 */
export function webhookSecret(): string {
  if (process.env.TELEGRAM_WEBHOOK_SECRET) return process.env.TELEGRAM_WEBHOOK_SECRET;
  const token = process.env.TELEGRAM_BOT_TOKEN ?? "";
  return createHash("sha256").update(`point-karma-webhook:${token}`).digest("hex");
}

export const BOT_USERNAME = process.env.VITE_BOT_USERNAME || "PointCampSagaBot";
