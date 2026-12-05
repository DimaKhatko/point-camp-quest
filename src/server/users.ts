// Server-only user store: the first-login flow and team verification actions.
//
// Every assignment runs inside a Firestore transaction so the House counters
// can't drift under concurrent logins / double-clicks, and assignment only
// happens on the pending→active (or new→active) transition — so repeat logins
// and second devices are idempotent no-ops.
import "@tanstack/react-start/server-only";

import { FieldValue, type Timestamp } from "firebase-admin/firestore";

import { db } from "./firebase-admin";
import { addToHouse, assignSmallerHouse, countersRef, isHouse, readCounters } from "./houses";
import { invites, members, newMemberDoc, parseInviteCode } from "./members";
import type { MemberDoc } from "./store";
import type { AppEntryResult, House, PendingUser, UserStatus } from "../lib/app-entry";
import type { VerifiedTelegramUser } from "./validate-telegram-init-data";

const USERS_COLLECTION = "users";
const JSON_HEADERS = { "content-type": "application/json" };

/** Firestore representation of a user document (doc id = String(telegramId)). */
interface UserDoc {
  telegramId: number;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  photoUrl: string | null;
  status: UserStatus;
  house: House | null;
  /** Game profile this account is bound to (set when the user becomes active). */
  memberId?: string | null;
  referredBy: number | null;
  createdAt: Timestamp;
  lastActiveAt: Timestamp;
}

function userRef(telegramId: number) {
  return db.collection(USERS_COLLECTION).doc(String(telegramId));
}

function notFound(): Response {
  return new Response(JSON.stringify({ error: "User not found" }), {
    status: 404,
    headers: JSON_HEADERS,
  });
}

function identityFields(user: VerifiedTelegramUser) {
  return {
    telegramId: user.id,
    username: user.username ?? null,
    firstName: user.first_name ?? null,
    lastName: user.last_name ?? null,
    photoUrl: user.photo_url ?? null,
  };
}

/** Parse a `ref_<telegramId>` start param; ignore self-referral and junk. */
export function parseReferral(startParam: string | null, selfId: number): number | null {
  if (!startParam) return null;
  const match = /^ref_(\d+)$/.exec(startParam);
  if (!match) return null;
  const inviterId = Number(match[1]);
  if (!Number.isSafeInteger(inviterId) || inviterId === selfId) return null;
  return inviterId;
}

function displayName(u: { firstName: string | null; username: string | null }): string {
  return u.firstName?.trim() || u.username || "Учасник";
}

/**
 * First-login flow, idempotent and transactional.
 *
 * - With a personal code from a House card (`c_<CODE>`): bind this Telegram
 *   account to the member the code belongs to and activate with that member's
 *   House. Works for a brand-new user and for one still waiting in the queue.
 * - Existing active/rejected user: only bump lastActiveAt. House and status
 *   never change. (An active user from before members existed gets a member
 *   profile created here, once.)
 * - Anyone else: pending, no House. A `ref_<id>` link is recorded but no longer
 *   admits anyone — only a card or the team can let a person into the game.
 */
export async function runFirstLogin(input: {
  user: VerifiedTelegramUser;
  startParam: string | null;
}): Promise<AppEntryResult> {
  const { user, startParam } = input;
  const ref = userRef(user.id);
  const referredBy = parseReferral(startParam, user.id);
  const code = parseInviteCode(startParam);

  return db.runTransaction(async (tx) => {
    // ---- READS (all before any write) ----
    const snap = await tx.get(ref);
    const existing = snap.exists ? (snap.data() as UserDoc) : null;

    if (existing && existing.status !== "pending") {
      if (existing.status === "active" && !existing.memberId) {
        // Legacy active user: give them a game profile.
        const memberRef = members().doc();
        tx.set(memberRef, {
          ...newMemberDoc({
            name: displayName(existing),
            house: existing.house ?? null,
            telegramId: user.id,
          }),
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.update(ref, { memberId: memberRef.id, lastActiveAt: FieldValue.serverTimestamp() });
        return { status: "active", house: existing.house ?? null, memberId: memberRef.id };
      }
      tx.update(ref, { lastActiveAt: FieldValue.serverTimestamp() });
      return {
        status: existing.status,
        house: existing.house ?? null,
        memberId: existing.memberId ?? null,
      };
    }

    let redeem: { memberId: string; house: House | null; inviteCode: string } | null = null;
    let codeProblem: AppEntryResult["codeProblem"];
    if (code) {
      const inviteSnap = await tx.get(invites().doc(code));
      const invite = inviteSnap.data() as { memberId?: string; usedBy?: number | null } | undefined;
      if (!inviteSnap.exists || !invite?.memberId) {
        codeProblem = "unknown_code";
      } else if (invite.usedBy != null && invite.usedBy !== user.id) {
        codeProblem = "code_used";
      } else {
        const memberSnap = await tx.get(members().doc(invite.memberId));
        const m = memberSnap.data() as Partial<MemberDoc> | undefined;
        if (!memberSnap.exists || !m) {
          codeProblem = "unknown_code";
        } else if (m.telegramId != null && m.telegramId !== user.id) {
          codeProblem = "code_used";
        } else if (m.active === false || m.consent === false) {
          codeProblem = "not_allowed";
        } else {
          redeem = {
            memberId: memberSnap.id,
            house: isHouse(m.house) ? m.house : null,
            inviteCode: code,
          };
        }
      }
    }
    const counters = redeem?.house ? await readCounters(db, tx) : null;

    // ---- WRITES ----
    const identity = {
      ...identityFields(user),
      lastActiveAt: FieldValue.serverTimestamp(),
    };

    if (redeem) {
      const fields = { status: "active", house: redeem.house, memberId: redeem.memberId };
      if (existing) {
        tx.update(ref, { ...identity, ...fields });
      } else {
        tx.set(ref, {
          ...identity,
          ...fields,
          referredBy: null,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      tx.update(members().doc(redeem.memberId), { telegramId: user.id });
      tx.update(invites().doc(redeem.inviteCode), {
        usedBy: user.id,
        usedAt: FieldValue.serverTimestamp(),
      });
      if (redeem.house && counters) {
        tx.set(countersRef(db), addToHouse(counters, redeem.house));
      }
      return { status: "active", house: redeem.house, memberId: redeem.memberId };
    }

    if (existing) {
      tx.update(ref, { lastActiveAt: FieldValue.serverTimestamp() });
    } else {
      tx.set(ref, {
        ...identity,
        status: "pending",
        house: null,
        memberId: null,
        referredBy,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    return { status: "pending", house: null, memberId: null, codeProblem };
  });
}

/** Pending users, oldest first. */
export async function listPendingUsers(): Promise<PendingUser[]> {
  // Single-field filter (auto-indexed); sort in memory to avoid needing a
  // composite index. The pending queue is small.
  const snap = await db.collection(USERS_COLLECTION).where("status", "==", "pending").get();

  const rows: PendingUser[] = snap.docs.map((doc) => {
    const u = doc.data() as UserDoc;
    return {
      telegramId: u.telegramId,
      username: u.username ?? null,
      firstName: u.firstName ?? null,
      lastName: u.lastName ?? null,
      photoUrl: u.photoUrl ?? null,
      createdAt: u.createdAt?.toMillis?.() ?? 0,
    };
  });

  rows.sort((a, b) => a.createdAt - b.createdAt);
  return rows;
}

/**
 * Restore a veteran's House. Only acts on a pending user; a decided user is
 * returned as-is (House is lifelong — never reassign).
 */
export async function confirmHouse(telegramId: number, house: House): Promise<AppEntryResult> {
  const ref = userRef(telegramId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref); // READ
    if (!snap.exists) throw notFound();
    const u = snap.data() as UserDoc;
    if (u.status !== "pending") {
      return { status: u.status, house: u.house ?? null, memberId: u.memberId ?? null };
    }
    const counters = await readCounters(db, tx); // READ (before any write)
    const memberRef = members().doc();
    tx.set(memberRef, {
      ...newMemberDoc({ name: displayName(u), house, telegramId }),
      createdAt: FieldValue.serverTimestamp(),
    }); // WRITE
    tx.update(ref, { status: "active", house, memberId: memberRef.id }); // WRITE
    tx.set(countersRef(db), addToHouse(counters, house)); // WRITE
    return { status: "active", house, memberId: memberRef.id };
  });
}

/** Admit a newcomer: auto-balance into the smaller House. Idempotent. */
export async function admitNewcomer(telegramId: number): Promise<AppEntryResult> {
  const ref = userRef(telegramId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref); // READ
    if (!snap.exists) throw notFound();
    const u = snap.data() as UserDoc;
    if (u.status !== "pending") {
      return { status: u.status, house: u.house ?? null, memberId: u.memberId ?? null };
    }
    const counters = await readCounters(db, tx); // READ (before any write)
    const { house, next } = assignSmallerHouse(counters);
    const memberRef = members().doc();
    tx.set(memberRef, {
      ...newMemberDoc({ name: displayName(u), house, telegramId }),
      createdAt: FieldValue.serverTimestamp(),
    }); // WRITE
    tx.update(ref, { status: "active", house, memberId: memberRef.id }); // WRITE
    tx.set(countersRef(db), next); // WRITE
    return { status: "active", house, memberId: memberRef.id };
  });
}

/**
 * Reject a pending user. No House, no counter change. Only acts on a pending
 * user; anything else is returned unchanged (idempotent).
 */
export async function rejectUser(telegramId: number): Promise<AppEntryResult> {
  const ref = userRef(telegramId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref); // READ
    if (!snap.exists) throw notFound();
    const u = snap.data() as UserDoc;
    if (u.status !== "pending") {
      return { status: u.status, house: u.house ?? null, memberId: u.memberId ?? null };
    }
    tx.update(ref, { status: "rejected" }); // WRITE
    return { status: "rejected", house: null, memberId: null };
  });
}
