// Lifetime Karma for taking part in a program (a camp shift, a trip).
// Safe to run again: each member gets it once per program.
import { die, dryRunNote, open, opt, ownerId, type Args } from "./lib";

export default async function program(args: Args): Promise<void> {
  const programId = args._[0];
  if (!programId) die('program <programId> [--title "Хорватія 2026"]');
  const { store, config } = await open();
  const snap = await store.members().where("programs", "array-contains", programId).get();
  if (snap.empty) die(`У базі немає учасників із програмою ${programId}.`);
  const title = opt(args, "title") ?? programId;
  console.log(
    `${snap.size} учасників отримають +${config.amounts.program} Карми за «${title}». У рахунок Домів це не йде.`,
  );
  if (!dryRunNote(args)) return;

  const { award } = await import("../src/server/award");
  let added = 0;
  for (const d of snap.docs) {
    const res = await award({
      memberId: d.id,
      amount: config.amounts.program,
      kind: "program",
      reason: `Участь: ${title}`,
      ref: programId,
      by: ownerId(),
      key: `program:${programId}:${d.id}`,
    });
    if (!res.duplicate) added++;
  }
  console.log(`✓ Нараховано ${added}; уже мали ${snap.size - added}.`);
}
