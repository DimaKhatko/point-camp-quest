// Seasons: a camp cup for a shift, an online season between shifts.
import type { House } from "../src/lib/app-entry";
import { die, dryRunNote, open, opt, ownerId, table, type Args } from "./lib";

const day = (s: string | undefined, name: string): Date => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) die(`--${name} у форматі 2027-01-10`);
  return new Date(`${s}T00:00:00Z`);
};

export default async function season(args: Args): Promise<void> {
  const [action, id] = args._;
  const { db, store, FieldValue, Timestamp, config, currentSeasonId } = await open();

  if (action === "status" || !action) {
    const snap = await store.seasons().get();
    if (snap.empty) return console.log("Сезонів ще немає. season open …");
    table([
      ["id", "назва", "тип", "стан", "Circles", "Spikes", "переможець"],
      ...snap.docs.map((d) => {
        const s = d.data();
        return [
          d.id + (d.id === currentSeasonId ? " ←" : ""),
          s.title,
          s.type,
          s.status,
          s.score?.circles?.sum ?? 0,
          s.score?.spikes?.sum ?? 0,
          s.winner ?? "",
        ];
      }),
    ]);
    return;
  }
  if (!id || !/^[a-z0-9-]{3,40}$/.test(id))
    die("Потрібен id сезону латиницею: online-2027, cro-2027-1");
  const ref = store.seasons().doc(id);
  const snap = await ref.get();

  if (action === "open") {
    if (snap.exists) die(`Сезон ${id} уже існує.`);
    const type =
      opt(args, "type") === "camp"
        ? "camp"
        : opt(args, "type") === "online"
          ? "online"
          : die("--type online або camp");
    const title = opt(args, "title") ?? die('--title "Сезон 2027"');
    const startsAt = day(opt(args, "from"), "from");
    const endsAt = day(opt(args, "to"), "to");
    if (endsAt <= startsAt) die("--to має бути пізніше за --from");
    if (currentSeasonId) {
      const cur = await store.seasons().doc(currentSeasonId).get();
      if (cur.data()?.status === "active")
        die(`Зараз іде сезон ${currentSeasonId}. Спершу: season close ${currentSeasonId}`);
    }
    let carry: House | null = null;
    const carryFrom = opt(args, "carry-from");
    if (carryFrom) {
      const prev = (await store.seasons().doc(carryFrom).get()).data();
      if (!prev || prev.status !== "closed") die(`Сезон ${carryFrom} не закрито.`);
      carry = prev.winner === "circles" || prev.winner === "spikes" ? prev.winner : null;
    }
    const cap = config.caps[type];
    console.log(`Відкриваємо «${title}» (${type}), ${opt(args, "from")} — ${opt(args, "to")}.`);
    console.log(
      `Стеля внеску в Дім: ${cap.amount} на ${cap.period === "day" ? "день" : "тиждень"} з людини.`,
    );
    if (carryFrom)
      console.log(
        carry
          ? `Дім ${carry} стартує з +${config.carryBonus} за перемогу в ${carryFrom}.`
          : `У ${carryFrom} нічия — стартового бонусу немає.`,
      );
    if (!dryRunNote(args)) return;

    const batch = db.batch();
    batch.set(ref, {
      type,
      title,
      status: "active",
      cap,
      startsAt: Timestamp.fromDate(startsAt),
      endsAt: Timestamp.fromDate(endsAt),
      score: { circles: { sum: 0, active: 0 }, spikes: { sum: 0, active: 0 } },
      recent: [],
      winner: null,
    });
    batch.set(store.boards().doc(id), { rows: {} });
    batch.set(store.appMeta(), { currentSeasonId: id }, { merge: true });
    await batch.commit();
    if (carry) {
      const { award } = await import("../src/server/award");
      await award({
        house: carry,
        amount: config.carryBonus,
        kind: "bonus",
        reason: "Перемога в минулому сезоні",
        by: ownerId(),
        key: `carry:${id}`,
      });
    }
    await store
      .adminLog()
      .add({
        action: "season_open",
        seasonId: id,
        by: ownerId(),
        at: FieldValue.serverTimestamp(),
      });
    console.log(
      "✓ Сезон відкрито. Особисті бали сезону в учасників почнуться з нуля, Карма лишається.",
    );
  } else if (action === "close") {
    if (!snap.exists) die(`Сезону ${id} немає.`);
    const s = snap.data()!;
    if (s.status === "closed") die(`Сезон ${id} уже закрито. Переможець: ${s.winner}.`);
    const c = s.score?.circles?.sum ?? 0;
    const k = s.score?.spikes?.sum ?? 0;
    const winner = c === k ? "tie" : c > k ? "circles" : "spikes";
    console.log(
      `«${s.title}»: Circles ${c} — Spikes ${k}. ${winner === "tie" ? "Нічия." : `Перемагає ${winner}.`}`,
    );
    console.log(
      "Після закриття рахунок сезону не змінюється, скасування старих балів на нього не впливає.",
    );
    if (!dryRunNote(args)) return;
    const batch = db.batch();
    batch.update(ref, { status: "closed", winner, closedAt: FieldValue.serverTimestamp() });
    if (currentSeasonId === id)
      batch.set(store.appMeta(), { currentSeasonId: null }, { merge: true });
    await batch.commit();
    await store
      .adminLog()
      .add({
        action: "season_close",
        seasonId: id,
        winner,
        by: ownerId(),
        at: FieldValue.serverTimestamp(),
      });
    console.log("✓ Сезон закрито.");
  } else die("season status | season open <id> … | season close <id>");
}
