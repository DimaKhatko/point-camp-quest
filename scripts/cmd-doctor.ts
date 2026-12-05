// Checks everything the app needs before real people are let in.
import { BOT, open, type Args } from "./lib";

export default async function doctor(_args: Args): Promise<void> {
  const need = [
    "FIREBASE_PROJECT_ID",
    "FIREBASE_CLIENT_EMAIL",
    "FIREBASE_PRIVATE_KEY",
    "TELEGRAM_BOT_TOKEN",
    "ADMIN_TELEGRAM_ID",
  ];
  const nice = ["SESSION_SECRET", "VITE_BOT_USERNAME", "STAFF_CHAT_ID", "TELEGRAM_WEBHOOK_SECRET"];
  let ok = true;
  console.log("Ключі (.env) — показуємо лише, чи вони є:");
  for (const k of need) {
    const present = !!process.env[k];
    if (!present) ok = false;
    console.log(`  ${present ? "✓" : "✗"} ${k}`);
  }
  for (const k of nice) console.log(`  ${process.env[k] ? "✓" : "·"} ${k} (необов'язково)`);
  if (!ok) {
    console.log("\nДодайте відсутні ключі в .env і запустіть ще раз.");
    process.exit(1);
  }

  const { store, currentSeasonId, config } = await open();
  const count = async (q: { count(): { get(): Promise<{ data(): { count: number } }> } }) =>
    (await q.count().get()).data().count;
  const [members, bound, invitesFree, staff, ledger] = await Promise.all([
    count(store.members()),
    count(store.members().where("telegramId", "!=", null)),
    count(store.invites().where("usedBy", "==", null)),
    count(store.staff()),
    count(store.ledger()),
  ]);
  console.log("\nБаза:");
  console.log(`  ✓ учасників ${members}, з них увійшли ${bound}; вільних карток ${invitesFree}`);
  console.log(`  ✓ команда: ${staff} + власник; записів у журналі ${ledger}`);
  if (currentSeasonId) {
    const s = (await store.seasons().doc(currentSeasonId).get()).data();
    console.log(
      `  ${s?.status === "active" ? "✓" : "✗"} сезон ${currentSeasonId}: ${s?.title ?? "?"} (${s?.status ?? "немає документа"})`,
    );
  } else {
    console.log("  · сезон не відкрито — бали Домам не рахуються (season open …)");
  }
  console.log(
    `  ✓ часовий пояс ${config.timezone}; стеля ${config.caps.online.amount}/тиждень онлайн, ${config.caps.camp.amount}/день у таборі`,
  );

  console.log("\nБот:");
  try {
    const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/getMe`);
    const body = (await res.json()) as { ok: boolean; result?: { username?: string } };
    if (!body.ok) throw new Error("токен не прийнято");
    const same = body.result?.username?.toLowerCase() === BOT.toLowerCase();
    console.log(
      `  ${same ? "✓" : "✗"} @${body.result?.username}${same ? "" : ` — а в налаштуваннях ${BOT} (VITE_BOT_USERNAME)`}`,
    );
    const hook = (await (
      await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/getWebhookInfo`)
    ).json()) as {
      result?: { url?: string; last_error_message?: string };
    };
    console.log(
      `  ${hook.result?.url ? "✓" : "·"} webhook: ${hook.result?.url || "не підключено"}${hook.result?.last_error_message ? ` — остання помилка: ${hook.result.last_error_message}` : ""}`,
    );
  } catch (err) {
    console.log(`  ✗ Telegram не відповів: ${err instanceof Error ? err.message : err}`);
  }
  console.log(
    "\nНагадування: ключ Firebase і токен бота з липня мають бути перевипущені до першого реального списку дітей.",
  );
}
