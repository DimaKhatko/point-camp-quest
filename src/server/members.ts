// Game profiles (`members`) and the personal codes printed on House cards
// (`invites`). A member exists before any Telegram account is bound to it,
// because members are created from the shift roster.
import "@tanstack/react-start/server-only";

import { FieldValue } from "firebase-admin/firestore";

import { db } from "./firebase-admin";
import { addToHouse, countersRef, isHouse, readCounters } from "./houses";
import { adminLog, invites, members, newMemberDoc, type MemberDoc } from "./store";
import type { RosterMember } from "../lib/api-types";
import type { AppEntryResult } from "../lib/app-entry";

/** `c_<CODE>` from a House card QR (bot `?start=` or Mini App `?startapp=`). */
export function parseInviteCode(startParam: string | null): string | null {
  if (!startParam) return null;
  const match = /^c_([A-Za-z0-9-]{4,32})$/.exec(startParam);
  return match ? match[1]!.toUpperCase() : null;
}

/** Active members for the team screen, sorted by name. */
export async function listRoster(): Promise<RosterMember[]> {
  const snap = await members().where("active", "==", true).get();
  const rows = snap.docs.map((doc) => {
    const d = doc.data() as Partial<MemberDoc>;
    return { id: doc.id, name: d.name ?? "", house: isHouse(d.house) ? d.house : null };
  });
  rows.sort((a, b) => a.name.localeCompare(b.name, "uk"));
  return rows;
}

/**
 * Team action on a pending user: bind their Telegram account to an existing
 * member from the roster (a veteran who lost their card, a second phone).
 * Only acts on a pending user and an unbound member; otherwise returns the
 * user unchanged.
 */
export async function bindUserToMember(
  telegramId: number,
  memberId: string,
  by: number,
): Promise<AppEntryResult> {
  const userRef = db.collection("users").doc(String(telegramId));
  const memberRef = members().doc(memberId);
  return db.runTransaction(async (tx) => {
    const [userSnap, memberSnap] = await Promise.all([tx.get(userRef), tx.get(memberRef)]);
    if (!userSnap.exists || !memberSnap.exists) {
      throw new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
    }
    const u = userSnap.data() as { status?: string; house?: unknown; memberId?: string };
    const m = memberSnap.data() as Partial<MemberDoc>;
    const current: AppEntryResult = {
      status: (u.status ?? "pending") as AppEntryResult["status"],
      house: isHouse(u.house) ? u.house : null,
      memberId: u.memberId ?? null,
    };
    if (u.status !== "pending") return current;
    if (m.telegramId != null && m.telegramId !== telegramId) {
      return { ...current, codeProblem: "code_used" };
    }
    const house = isHouse(m.house) ? m.house : null;
    const counters = house ? await readCounters(db, tx) : null;

    tx.update(userRef, { status: "active", house, memberId });
    tx.update(memberRef, { telegramId });
    if (house && counters) tx.set(countersRef(db), addToHouse(counters, house));
    tx.set(adminLog().doc(), {
      action: "bind_member",
      telegramId,
      memberId,
      by,
      at: FieldValue.serverTimestamp(),
    });
    return { status: "active", house, memberId };
  });
}

export { invites, members, newMemberDoc };
