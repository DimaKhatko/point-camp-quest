// The only place Karma and House scores change.
//
// Every change is one Firestore transaction that appends a ledger entry and
// updates the member, the season and the season board together — so the totals
// can always be recomputed from the ledger (see scripts/verify.ts). The rules
// themselves live in src/lib/karma.ts; this file only reads, plans and writes.
import "@tanstack/react-start/server-only";

import type { DocumentReference, Transaction } from "firebase-admin/firestore";

import { db } from "./firebase-admin";
import { getAppMeta } from "./config";
import {
  boards,
  ledger,
  memberPatch,
  members,
  memberState,
  seasons,
  seasonState,
  type LedgerDoc,
} from "./store";
import { KarmaError, planAward, planReversal, type AwardInput, type AwardPlan } from "../lib/karma";
import type { Role } from "../lib/app-entry";

export interface AwardRequest extends Omit<AwardInput, "at"> {
  /**
   * Idempotency key. The ledger entry gets a predictable id derived from it, so
   * repeating the same operation (double tap, Telegram retry, re-run script)
   * records nothing the second time.
   */
  key?: string;
}

export interface AwardOutcome {
  entryId: string;
  duplicate: boolean;
  entry: LedgerDoc;
  statusUp: string | null;
  memberName: string | null;
}

function entryIdFromKey(key: string): string {
  return key.replace(/[^A-Za-z0-9:_-]/g, "_").slice(0, 200);
}

function applyPlan(tx: Transaction, entryRef: DocumentReference, plan: AwardPlan): void {
  tx.set(entryRef, plan.entry);
  if (plan.member) {
    tx.update(members().doc(plan.member.id), memberPatch(plan.member));
  }
  if (plan.season) {
    tx.update(seasons().doc(plan.season.id), {
      score: plan.season.score,
      recent: plan.season.recent,
    });
  }
  // Keep the season board in step so the Houses screen is a single read.
  const m = plan.member;
  if (m && m.house && m.seasonId && plan.entry.seasonId === m.seasonId) {
    tx.set(
      boards().doc(m.seasonId),
      { rows: { [m.id]: { n: m.name, h: m.house, k: m.seasonKarma } } },
      { merge: true },
    );
  }
}

/** Record an award. Throws KarmaError for invalid input. */
export async function award(request: AwardRequest): Promise<AwardOutcome> {
  const meta = await getAppMeta();
  const { key, ...input } = request;
  const at = Date.now();
  const entryRef = key ? ledger().doc(entryIdFromKey(key)) : ledger().doc();
  const seasonRef = meta.currentSeasonId ? seasons().doc(meta.currentSeasonId) : null;
  const memberRef = input.memberId ? members().doc(input.memberId) : null;

  return db.runTransaction(async (tx) => {
    const [existing, memberSnap, seasonSnap] = await Promise.all([
      key ? tx.get(entryRef) : null,
      memberRef ? tx.get(memberRef) : null,
      seasonRef ? tx.get(seasonRef) : null,
    ]);

    const memberName = memberSnap?.exists ? ((memberSnap.data()?.name as string) ?? null) : null;
    if (existing?.exists) {
      return {
        entryId: entryRef.id,
        duplicate: true,
        entry: existing.data() as LedgerDoc,
        statusUp: null,
        memberName,
      };
    }
    if (memberRef && !memberSnap?.exists) throw new KarmaError("no_member", "member not found");

    const season = seasonSnap ? seasonState(seasonSnap) : null;
    const live = season && seasonSnap?.data()?.status === "active" ? season : null;
    const plan = planAward(
      memberSnap ? memberState(memberSnap) : null,
      live,
      { ...input, at },
      {
        timezone: meta.config.timezone,
        statuses: meta.config.statuses,
      },
    );
    applyPlan(tx, entryRef, plan);
    return {
      entryId: entryRef.id,
      duplicate: false,
      entry: plan.entry,
      statusUp: plan.statusUp?.name ?? null,
      memberName,
    };
  });
}

const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Cancel an entry with an opposite one. Staff may undo their own awards for
 * 24 hours; the owner may undo anything. Undoing twice is a no-op.
 */
export async function reverseEntry(
  entryId: string,
  actor: { telegramId: number; role: Role },
): Promise<AwardOutcome> {
  const meta = await getAppMeta();
  const at = Date.now();
  const entryRef = ledger().doc(entryId);
  const reversalRef = ledger().doc(entryIdFromKey(`rev:${entryId}`));

  return db.runTransaction(async (tx) => {
    const [entrySnap, reversalSnap] = await Promise.all([tx.get(entryRef), tx.get(reversalRef)]);
    if (!entrySnap.exists) throw new KarmaError("no_member", "entry not found");
    const entry = entrySnap.data() as LedgerDoc;

    if (reversalSnap.exists) {
      return {
        entryId: reversalRef.id,
        duplicate: true,
        entry: reversalSnap.data() as LedgerDoc,
        statusUp: null,
        memberName: null,
      };
    }
    const own = entry.by === actor.telegramId && at - entry.at <= UNDO_WINDOW_MS;
    if (actor.role !== "owner" && !own) {
      throw new Response(JSON.stringify({ error: "Forbidden", reason: "undo_not_allowed" }), {
        status: 403,
      });
    }

    const [memberSnap, seasonSnap] = await Promise.all([
      entry.memberId ? tx.get(members().doc(entry.memberId)) : null,
      entry.seasonId ? tx.get(seasons().doc(entry.seasonId)) : null,
    ]);
    const season =
      seasonSnap && seasonSnap.data()?.status === "active" ? seasonState(seasonSnap) : null;
    const plan = planReversal(
      entryId,
      entry,
      memberSnap?.exists ? memberState(memberSnap) : null,
      season,
      actor.telegramId,
      at,
      meta.config.timezone,
    );
    applyPlan(tx, reversalRef, plan);
    tx.update(entryRef, { reversedBy: reversalRef.id });
    return {
      entryId: reversalRef.id,
      duplicate: false,
      entry: plan.entry,
      statusUp: null,
      memberName: memberSnap?.exists ? ((memberSnap.data()?.name as string) ?? null) : null,
    };
  });
}
