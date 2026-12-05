// Team accounts: who may award points and let people in.
import { die, open, ownerId, table, type Args, opt } from "./lib";

export default async function staff(args: Args): Promise<void> {
  const [action, idRaw] = args._;
  const { store, FieldValue } = await open();

  if (action === "list" || !action) {
    const snap = await store.staff().get();
    table([
      ["telegramId", "роль", "ім'я", "активний"],
      ...snap.docs.map((d) => [
        d.id,
        d.data().role,
        d.data().name ?? "",
        d.data().active === false ? "ні" : "так",
      ]),
    ]);
    console.log(`\nВласник за ADMIN_TELEGRAM_ID: ${ownerId() || "не задано"}`);
    return;
  }
  const id = Number(idRaw);
  if (!Number.isSafeInteger(id) || id <= 0)
    die("Потрібен числовий Telegram ID (його показує екран «Вхід» у команди або @userinfobot).");
  const ref = store.staff().doc(String(id));

  if (action === "add") {
    const role = opt(args, "role") === "owner" ? "owner" : "staff";
    await ref.set(
      { role, name: opt(args, "name") ?? "", active: true, addedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    console.log(
      `✓ ${id} — ${role}. Вкладка «Команда» з'явиться після наступного відкриття застосунку.`,
    );
  } else if (action === "remove") {
    await ref.set({ active: false }, { merge: true });
    console.log(`✓ ${id} більше не в команді. Його бали в журналі лишаються.`);
  } else die("staff add <telegramId> | staff remove <telegramId> | staff list");
  await store
    .adminLog()
    .add({
      action: `staff_${action}`,
      telegramId: id,
      by: ownerId(),
      at: FieldValue.serverTimestamp(),
    });
}
