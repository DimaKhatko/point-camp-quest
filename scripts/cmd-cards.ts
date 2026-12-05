// House cards for printing: bun run karma cards → out/cards.html → друк у PDF.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { cardsHtml, type Card } from "./cards-html";
import { BOT, die, open, opt, type Args } from "./lib";

export default async function cards(args: Args): Promise<void> {
  const { store, config } = await open();
  const program = opt(args, "program");
  const out = opt(args, "out") ?? "out/cards.html";
  // `{bot}` and `{code}` are filled in. The default goes through the bot, which
  // binds the account and answers with a button into the game. To open the Mini
  // App straight from the camera instead (needs the Main Mini App set in
  // BotFather): CARD_LINK_TEMPLATE="https://t.me/{bot}?startapp=c_{code}"
  const template = process.env.CARD_LINK_TEMPLATE ?? "https://t.me/{bot}?start=c_{code}";

  const [memberSnap, inviteSnap] = await Promise.all([
    store.members().where("active", "==", true).get(),
    store.invites().where("usedBy", "==", null).get(),
  ]);
  const inviteByMember = new Map<string, string>();
  inviteSnap.docs.forEach((d) => inviteByMember.set(d.data().memberId, d.id));

  const list: Card[] = [];
  let skippedNoConsent = 0;
  for (const d of memberSnap.docs) {
    const m = d.data();
    const code = inviteByMember.get(d.id);
    if (!code || (m.house !== "circles" && m.house !== "spikes")) continue;
    if (program && !(m.programs ?? []).includes(program)) continue;
    if (m.telegramId != null && !args.flags.all) continue;
    if (m.consent === false) {
      skippedNoConsent++;
      continue;
    }
    list.push({
      name: m.name,
      house: m.house,
      inviteCode: code,
      inviteUrl: template.replace("{bot}", BOT).replace("{code}", code),
      familyCode: m.familyCode ?? null,
      referralUrl: m.familyCode
        ? `${config.referral.landingUrl}?ref=${encodeURIComponent(m.familyCode)}`
        : null,
    });
  }
  if (list.length === 0) die("Немає карток для друку: усі вже увійшли або список порожній.");
  list.sort((a, b) => a.house.localeCompare(b.house) || a.name.localeCompare(b.name, "uk"));

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await cardsHtml(list, config.referral.discountText));
  console.log(`✓ ${list.length} карток → ${out}`);
  if (skippedNoConsent) console.log(`  Без згоди батьків пропущено: ${skippedNoConsent}.`);
  console.log("  Відкрийте файл у браузері → Друк → A4, без полів браузера → Зберегти як PDF.");
  console.log("  Картка згинається навпіл: ліва частина — дитині, права — батькам.");
}
