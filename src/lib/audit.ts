// Recompute every total from the ledger. The ledger is the source of truth;
// members, seasons and boards only cache sums of it. `verify` compares the two.
import type { House } from "./app-entry";
import type { LedgerEntry } from "./karma";

export interface LedgerTotals {
  /** Lifetime Karma per member. */
  karma: Record<string, number>;
  /** Karma per member inside each season: seasonKarma[seasonId][memberId]. */
  seasonKarma: Record<string, Record<string, number>>;
  /** House score per season. */
  score: Record<string, Record<House, { sum: number; active: number }>>;
}

export function totalsFromLedger(entries: LedgerEntry[]): LedgerTotals {
  const karma: LedgerTotals["karma"] = {};
  const seasonKarma: LedgerTotals["seasonKarma"] = {};
  const score: LedgerTotals["score"] = {};
  const memberHouse: Record<string, Record<string, House>> = {};

  for (const e of entries) {
    if (e.memberId) karma[e.memberId] = (karma[e.memberId] ?? 0) + e.amount;
    if (!e.seasonId) continue;
    const s = (score[e.seasonId] ??= {
      circles: { sum: 0, active: 0 },
      spikes: { sum: 0, active: 0 },
    });
    if (e.house) s[e.house].sum += e.toHouse;
    if (e.memberId) {
      const sk = (seasonKarma[e.seasonId] ??= {});
      sk[e.memberId] = (sk[e.memberId] ?? 0) + e.amount;
      if (e.house) (memberHouse[e.seasonId] ??= {})[e.memberId] = e.house;
    }
  }
  for (const [seasonId, perMember] of Object.entries(seasonKarma)) {
    for (const [memberId, k] of Object.entries(perMember)) {
      const house = memberHouse[seasonId]?.[memberId];
      if (house && k > 0) score[seasonId]![house].active += 1;
    }
  }
  return { karma, seasonKarma, score };
}

export interface StoredTotals {
  members: { id: string; karma: number; seasonId: string | null; seasonKarma: number }[];
  seasons: { id: string; score: Record<House, { sum: number; active: number }> }[];
}

/** Human-readable differences between stored totals and the ledger. Empty = all good. */
export function diffTotals(ledger: LedgerTotals, stored: StoredTotals): string[] {
  const out: string[] = [];
  const ids = new Set(stored.members.map((m) => m.id));
  for (const m of stored.members) {
    const k = ledger.karma[m.id] ?? 0;
    if (k !== m.karma) out.push(`member ${m.id}: karma ${m.karma}, у журналі ${k}`);
    if (m.seasonId) {
      const sk = ledger.seasonKarma[m.seasonId]?.[m.id] ?? 0;
      if (sk !== m.seasonKarma) {
        out.push(`member ${m.id}: seasonKarma ${m.seasonKarma}, у журналі ${sk} (${m.seasonId})`);
      }
    }
  }
  for (const id of Object.keys(ledger.karma)) {
    if (!ids.has(id)) out.push(`журнал посилається на невідомого учасника ${id}`);
  }
  for (const s of stored.seasons) {
    const l = ledger.score[s.id] ?? {
      circles: { sum: 0, active: 0 },
      spikes: { sum: 0, active: 0 },
    };
    for (const h of ["circles", "spikes"] as const) {
      if (l[h].sum !== s.score[h].sum) {
        out.push(`season ${s.id} ${h}: рахунок ${s.score[h].sum}, у журналі ${l[h].sum}`);
      }
      if (l[h].active !== s.score[h].active) {
        out.push(`season ${s.id} ${h}: активних ${s.score[h].active}, у журналі ${l[h].active}`);
      }
    }
  }
  return out;
}
