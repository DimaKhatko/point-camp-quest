// One-off fixes for a single member.
import type { House } from "../src/lib/app-entry";
import { makeInviteCode } from "../src/lib/roster";
import { die, dryRunNote, open, opt, ownerId, table, type Args } from "./lib";

export default async function member(args: Args): Promise<void> {
  const [action, id, value] = args._;
  const ctx = await open();
  const { db, store, FieldValue, currentSeasonId } = ctx;

  if (action === "list" || !action) {
    const house = opt(args, "house");
    const snap = await store.members().get();
    const rows = snap.docs
      .map(
        (d) =>
          ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as Record<string, unknown> & {
            id: string;
          },
      )
      .filter((m) => !house || m.house === house)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), "uk"));
    table([
      ["id", "ім'я", "Дім", "Карма", "код родини", "увійшов", "активний"],
      ...rows.map((m) => [
        m.id,
        String(m.name),
        String(m.house ?? "—"),
        Number(m.karma ?? 0),
        String(m.familyCode ?? ""),
        m.telegramId != null ? "так" : "ні",
        m.active === false ? "ні" : "так",
      ]),
    ]);
    return;
  }
  if (!id) die("Потрібен id учасника (bun run karma member list).");
  const ref = store.members().doc(id);
  const snap = await ref.get();
  if (!snap.exists) die(`Учасника ${id} немає.`);
  const m = snap.data()!;
  const log = (extra: Record<string, unknown> = {}) =>
    store
      .adminLog()
      .add({
        action: `member_${action}`,
        memberId: id,
        by: ownerId(),
        at: FieldValue.serverTimestamp(),
        ...extra,
      });

  if (action === "house") {
    if (value !== "circles" && value !== "spikes") die("member house <id> circles|spikes");
    if (m.house === value) die(`${m.name} уже в ${value}.`);
    if (currentSeasonId && m.seasonId === currentSeasonId && (m.seasonKarma ?? 0) > 0) {
      die(
        `${m.name} уже має бали в цьому сезоні — вони зараховані Дому ${m.house}. Переводити можна між сезонами.`,
      );
    }
    console.log(`${m.name}: ${m.house ?? "—"} → ${value}`);
    if (!dryRunNote(args)) return;
    const batch = db.batch();
    batch.update(ref, { house: value as House });
    if (m.telegramId != null)
      batch.update(db.collection("users").doc(String(m.telegramId)), { house: value });
    await batch.commit();
    await log({ from: m.house ?? null, to: value });
    console.log("✓ Переведено.");
  } else if (action === "code") {
    const code = (value ?? "").toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code))
      die("Код родини: 4–12 латинських літер і цифр, напр. MARK27.");
    console.log(`${m.name}: код родини ${m.familyCode ?? "—"} → ${code}`);
    if (!dryRunNote(args)) return;
    await ref.update({ familyCode: code });
    await log({ code });
    console.log("✓ Записано.");
  } else if (action === "reissue") {
    const code = makeInviteCode(Math.random);
    console.log(`${m.name}: стара прив'язка Telegram знімається, нова картка з кодом ${code}.`);
    if (!dryRunNote(args)) return;
    const old = await store.invites().where("memberId", "==", id).get();
    const batch = db.batch();
    old.docs.forEach((d) => batch.delete(d.ref));
    batch.set(store.invites().doc(code), {
      memberId: id,
      usedBy: null,
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.update(ref, { telegramId: null });
    if (m.telegramId != null) {
      batch.set(
        db.collection("users").doc(String(m.telegramId)),
        { status: "pending", house: null, memberId: null },
        { merge: true },
      );
    }
    await batch.commit();
    await log();
    console.log("✓ Готово. Надрукуйте: bun run karma cards");
  } else if (action === "off") {
    console.log(`${m.name}: вхід закривається, бали й історія лишаються.`);
    if (!dryRunNote(args)) return;
    await ref.update({ active: false, consent: false });
    if (m.telegramId != null) {
      await db
        .collection("users")
        .doc(String(m.telegramId))
        .set({ status: "rejected" }, { merge: true });
    }
    await log();
    console.log("✓ Закрито.");
  } else if (action === "forget") {
    console.log(
      `${m.name}: ім'я, Telegram, картки й надіслані роботи буде видалено. Суми в журналі лишаються без імені.`,
    );
    if (!dryRunNote(args)) return;
    const [invites, subs, boards, seasons] = await Promise.all([
      store.invites().where("memberId", "==", id).get(),
      store.submissions().where("memberId", "==", id).get(),
      store.boards().get(),
      store.seasons().get(),
    ]);
    const batch = db.batch();
    [...invites.docs, ...subs.docs].forEach((d) => batch.delete(d.ref));
    boards.docs.forEach((d) => {
      if (d.data().rows?.[id]) batch.update(d.ref, { [`rows.${id}`]: FieldValue.delete() });
    });
    seasons.docs.forEach((d) => {
      const recent = (d.data().recent ?? []) as { text: string }[];
      const kept = recent.filter((e) => !e.text.startsWith(`${m.name}:`));
      if (kept.length !== recent.length) batch.update(d.ref, { recent: kept });
    });
    if (m.telegramId != null) batch.delete(db.collection("users").doc(String(m.telegramId)));
    batch.update(ref, {
      name: "Учасник",
      telegramId: null,
      familyCode: null,
      active: false,
      consent: false,
    });
    await batch.commit();
    await log();
    console.log("✓ Видалено.");
  } else die("member list | house | code | reissue | off | forget");
}
