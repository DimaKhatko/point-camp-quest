// Connect the bot to the deployed app (once, and again after changing the bot token).
import { die, type Args } from "./lib";

export default async function webhook(args: Args): Promise<void> {
  const [action, url] = args._;
  const token = process.env.TELEGRAM_BOT_TOKEN ?? die("Немає TELEGRAM_BOT_TOKEN у .env");
  const call = async (method: string, payload: Record<string, unknown> = {}) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return (await res.json()) as {
      ok: boolean;
      description?: string;
      result?: Record<string, unknown>;
    };
  };

  if (action === "set") {
    if (!url || !/^https:\/\/[^/]+$/.test(url))
      die("webhook set https://ваш-застосунок.vercel.app (без шляху в кінці)");
    const { webhookSecret } = await import("../src/server/telegram-api");
    const res = await call("setWebhook", {
      url: `${url}/api/telegram`,
      secret_token: webhookSecret(),
      allowed_updates: ["message", "callback_query"],
    });
    console.log(res.ok ? `✓ Бот підключено до ${url}/api/telegram` : `✗ ${res.description}`);
    console.log(
      "  На сервері мають бути ті самі TELEGRAM_BOT_TOKEN і TELEGRAM_WEBHOOK_SECRET (якщо заданий), що й тут.",
    );
  } else if (action === "off") {
    const res = await call("deleteWebhook");
    console.log(res.ok ? "✓ Webhook вимкнено." : `✗ ${res.description}`);
  } else {
    const res = await call("getWebhookInfo");
    console.log(res.result);
  }
}
