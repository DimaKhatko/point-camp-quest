// Firestore references and document <-> state converters for the game data.
import "@tanstack/react-start/server-only";

import type { DocumentSnapshot, Timestamp } from "firebase-admin/firestore";

import { db } from "./firebase-admin";
import { isHouse } from "./houses";
import type { House } from "../lib/app-entry";
import type { CapRule } from "../lib/karma-config";
import type { LedgerEntry, MemberState, RecentEvent, SeasonState } from "../lib/karma";

export const members = () => db.collection("members");
export const invites = () => db.collection("invites");
export const staff = () => db.collection("staff");
export const seasons = () => db.collection("seasons");
export const boards = () => db.collection("boards");
export const ledger = () => db.collection("ledger");
export const missions = () => db.collection("missions");
export const submissions = () => db.collection("submissions");
export const referrals = () => db.collection("referrals");
export const adminLog = () => db.collection("adminLog");
export const appMeta = () => db.collection("meta").doc("app");

/** Stored member: scoring state plus identity and housekeeping fields. */
export interface MemberDoc extends Omit<MemberState, "id"> {
  programs: string[];
  /** Family referral code, e.g. "MARK27". */
  familyCode: string | null;
  /** Bound Telegram account; null until the first login with a card. */
  telegramId: number | null;
  /** Parents agreed to the child taking part in the online game. */
  consent: boolean;
  active: boolean;
  createdAt: Timestamp | null;
}

export function newMemberDoc(input: {
  name: string;
  house: House | null;
  telegramId?: number | null;
  programs?: string[];
  familyCode?: string | null;
  consent?: boolean;
}): Omit<MemberDoc, "createdAt"> {
  return {
    name: input.name,
    house: input.house,
    karma: 0,
    seasonId: null,
    seasonKarma: 0,
    capKey: null,
    capUsed: 0,
    weekKey: null,
    weekKarma: 0,
    missions: 0,
    programs: input.programs ?? [],
    familyCode: input.familyCode ?? null,
    telegramId: input.telegramId ?? null,
    consent: input.consent ?? true,
    active: true,
  };
}

export function memberState(snap: DocumentSnapshot): MemberState {
  const d = (snap.data() ?? {}) as Partial<MemberDoc>;
  return {
    id: snap.id,
    name: d.name ?? "",
    house: isHouse(d.house) ? d.house : null,
    karma: d.karma ?? 0,
    seasonId: d.seasonId ?? null,
    seasonKarma: d.seasonKarma ?? 0,
    capKey: d.capKey ?? null,
    capUsed: d.capUsed ?? 0,
    weekKey: d.weekKey ?? null,
    weekKarma: d.weekKarma ?? 0,
    missions: d.missions ?? 0,
  };
}

/** The scoring fields of a member, for writing back after an award. */
export function memberPatch(m: MemberState) {
  return {
    karma: m.karma,
    seasonId: m.seasonId,
    seasonKarma: m.seasonKarma,
    capKey: m.capKey,
    capUsed: m.capUsed,
    weekKey: m.weekKey,
    weekKarma: m.weekKarma,
    missions: m.missions,
  };
}

export interface SeasonDoc {
  type: "camp" | "online";
  title: string;
  startsAt: Timestamp;
  endsAt: Timestamp;
  status: "planned" | "active" | "closed";
  cap: CapRule;
  score: Record<House, { sum: number; active: number }>;
  recent: RecentEvent[];
  winner?: House | "tie" | null;
}

export function seasonState(snap: DocumentSnapshot): SeasonState | null {
  if (!snap.exists) return null;
  const d = snap.data() as Partial<SeasonDoc>;
  const score = d.score ?? ({} as SeasonDoc["score"]);
  return {
    id: snap.id,
    type: d.type === "camp" ? "camp" : "online",
    title: d.title ?? "",
    cap: d.cap ?? { period: "week", amount: 300 },
    score: {
      circles: { sum: score.circles?.sum ?? 0, active: score.circles?.active ?? 0 },
      spikes: { sum: score.spikes?.sum ?? 0, active: score.spikes?.active ?? 0 },
    },
    recent: Array.isArray(d.recent) ? d.recent : [],
  };
}

export type LedgerDoc = LedgerEntry & { reversedBy?: string | null };
