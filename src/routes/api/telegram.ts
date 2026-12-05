import { timingSafeEqual } from "node:crypto";

import { createFileRoute } from "@tanstack/react-router";

// Telegram webhook. Set it once with:  bun run karma webhook set https://<app>
// Always answers 200 after the secret check, so Telegram doesn't re-send an
// update that failed for a reason a retry wouldn't fix.
export const Route = createFileRoute("/api/telegram")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Without a bot token the derived secret would be guessable.
        if (!process.env.TELEGRAM_BOT_TOKEN) return new Response("not configured", { status: 503 });
        const { webhookSecret } = await import("../../server/telegram-api");
        const given = Buffer.from(request.headers.get("x-telegram-bot-api-secret-token") ?? "");
        const expected = Buffer.from(webhookSecret());
        if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
          return new Response("forbidden", { status: 403 });
        }
        const update = await request.json().catch(() => null);
        if (update && typeof update === "object") {
          try {
            const { handleUpdate } = await import("../../server/bot");
            await handleUpdate(update, process.env.APP_URL || new URL(request.url).origin);
          } catch (err) {
            console.error("[bot] update failed:", err instanceof Error ? err.message : err);
          }
        }
        return new Response("ok");
      },
    },
  },
});
