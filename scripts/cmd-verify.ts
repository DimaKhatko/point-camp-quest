// Recompute every total from the ledger and compare with what is stored.
import { diffTotals, totalsFromLedger } from "../src/lib/audit";
import type { LedgerEntry } from "../src/lib/karma";
import { open, type Args } from "./lib";

export default async function verify(_args: Args): Promise<void> {
  const { store } = await open();
  const [ledger, members, seasons] = await Promise.all([
    store.ledger().get(),
    store.members().get(),
    store.seasons().get(),
  ]);
  const totals = totalsFromLedger(ledger.docs.map((d) => d.data() as LedgerEntry));
  const diffs = diffTotals(totals, {
    members: members.docs.map((d) => ({
      id: d.id,
      karma: d.data().karma ?? 0,
      seasonId: d.data().seasonId ?? null,
      seasonKarma: d.data().seasonKarma ?? 0,
    })),
    seasons: seasons.docs.map((d) => ({
      id: d.id,
      score: {
        circles: {
          sum: d.data().score?.circles?.sum ?? 0,
          active: d.data().score?.circles?.active ?? 0,
        },
        spikes: {
          sum: d.data().score?.spikes?.sum ?? 0,
          active: d.data().score?.spikes?.active ?? 0,
        },
      },
    })),
  });
  console.log(
    `Журнал: ${ledger.size} записів, учасників ${members.size}, сезонів ${seasons.size}.`,
  );
  if (diffs.length === 0) return console.log("✓ Усі суми збігаються з журналом.");
  console.log(`✗ Розбіжностей: ${diffs.length}`);
  diffs.forEach((d) => console.log(`  ${d}`));
  process.exit(2);
}
