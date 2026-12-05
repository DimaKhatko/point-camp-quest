// Shift roster → members, personal card codes and family codes.
import { readFileSync } from "node:fs";

import type { WriteBatch } from "firebase-admin/firestore";

import type { House } from "../src/lib/app-entry";
import { balanceHouses, makeFamilyCode, makeInviteCode, parseRoster } from "../src/lib/roster";
import { die, dryRunNote, open, opt, ownerId, table, type Args } from "./lib";

export default async function importRoster(args: Args): Promise<void> {
  const file = args._[0];
  if (!file) die("Вкажіть файл: bun run karma import roster.csv --program cro-2027-1");
  const parsed = parseRoster(readFileSync(file, "utf8"), opt(args, "program"));
  parsed.warnings.forEach((w) => console.log(`! ${w}`));
  if (parsed.errors.length > 0) die(`Виправте файл:\n  ${parsed.errors.join("\n  ")}`);

  const { db, store, FieldValue } = await open();
  const [memberSnap, inviteSnap] = await Promise.all([
    store.members().get(),
    store.invites().get(),
  ]);
  const existing = new Map<string, { id: string; programs: string[]; familyCode: string | null }>();
  const counts: Record<House, number> = { circles: 0, spikes: 0 };
  const takenFamily = new Set<string>();
  for (const d of memberSnap.docs) {
    const m = d.data();
    existing.set(`${String(m.name).toLowerCase()}|${m.house ?? ""}`, {
      id: d.id,
      programs: m.programs ?? [],
      familyCode: m.familyCode ?? null,
    });
    if (m.active !== false && (m.house === "circles" || m.house === "spikes"))
      counts[m.house as House]++;
    if (m.familyCode) takenFamily.add(m.familyCode);
  }
  const takenInvites = new Set(inviteSnap.docs.map((d) => d.id));

  // Rows that match an existing member only get their programs updated.
  const fresh = parsed.rows.filter(
    (r) => !existing.has(`${r.name.toLowerCase()}|${r.house ?? ""}`),
  );
  const known = parsed.rows.filter((r) => !fresh.includes(r));
  const placed = balanceHouses(fresh, counts);

  const familyCodes = new Map<string, string>();
  const plan = placed.map((r) => {
    let familyCode = r.family ? familyCodes.get(r.family) : undefined;
    if (!familyCode) {
      familyCode = makeFamilyCode(r.name, takenFamily, Math.random);
      takenFamily.add(familyCode);
      if (r.family) familyCodes.set(r.family, familyCode);
    }
    let invite = makeInviteCode(Math.random);
    while (takenInvites.has(invite)) invite = makeInviteCode(Math.random);
    takenInvites.add(invite);
    return { ...r, familyCode, invite, ref: store.members().doc() };
  });

  console.log(`\nНові учасники: ${plan.length}. Уже в базі (оновимо програми): ${known.length}.\n`);
  table([
    ["ім'я", "Дім", "код родини", "згода"],
    ...plan.map((p) => [p.name, p.house, p.familyCode, p.consent ? "так" : "НІ"]),
  ]);
  const after = { ...counts };
  plan.forEach((p) => after[p.house]++);
  console.log(`\nПісля імпорту: Circles ${after.circles}, Spikes ${after.spikes}.`);
  if (!dryRunNote(args)) return;

  const ops: ((b: WriteBatch) => void)[] = [];
  for (const p of plan) {
    ops.push((b) =>
      b.set(p.ref, {
        ...store.newMemberDoc({
          name: p.name,
          house: p.house,
          programs: p.programs,
          familyCode: p.familyCode,
          consent: p.consent,
        }),
        createdAt: FieldValue.serverTimestamp(),
      }),
    );
    ops.push((b) =>
      b.set(store.invites().doc(p.invite), {
        memberId: p.ref.id,
        usedBy: null,
        createdAt: FieldValue.serverTimestamp(),
      }),
    );
  }
  for (const r of known) {
    const e = existing.get(`${r.name.toLowerCase()}|${r.house ?? ""}`)!;
    if (r.programs.length > 0) {
      ops.push((b) =>
        b.update(store.members().doc(e.id), {
          programs: FieldValue.arrayUnion(...r.programs),
          consent: r.consent,
          active: true,
        }),
      );
    }
  }
  for (let i = 0; i < ops.length; i += 400) {
    const batch = db.batch();
    ops.slice(i, i + 400).forEach((op) => op(batch));
    await batch.commit();
  }
  await store
    .adminLog()
    .add({
      action: "import_roster",
      created: plan.length,
      updated: known.length,
      by: ownerId(),
      at: FieldValue.serverTimestamp(),
    });
  console.log(`✓ Записано. Далі: bun run karma cards — картки для друку.`);
}
