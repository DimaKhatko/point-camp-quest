// Read models for the screens. Each screen is a handful of document reads.
import "@tanstack/react-start/server-only";

import type { Timestamp } from "firebase-admin/firestore";

import { getAppMeta } from "./config";
import {
  boards,
  members,
  missions,
  seasons,
  seasonState,
  submissions,
  memberState,
  type MemberDoc,
  type SeasonDoc,
} from "./store";
import { isHouse } from "./houses";
import type { BoardRow, HomeData, HousesData } from "../lib/api-types";
import type { House, Role } from "../lib/app-entry";
import { statusFor, weekKey } from "../lib/karma";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TOP_ROWS = 30;

type StoredRow = { n?: string; h?: unknown; k?: number };

function sortedBoard(data: Record<string, unknown> | undefined): BoardRow[] {
  const rows = (data?.rows ?? {}) as Record<string, StoredRow>;
  return Object.entries(rows)
    .filter(([, r]) => isHouse(r.h) && (r.k ?? 0) > 0)
    .map(([id, r]) => ({ id, name: r.n ?? "", house: r.h as House, karma: r.k ?? 0 }))
    .sort((a, b) => b.karma - a.karma || a.name.localeCompare(b.name, "uk"));
}

function referralUrl(landingUrl: string, code: string): string | null {
  if (!landingUrl) return null;
  const sep = landingUrl.includes("?") ? "&" : "?";
  return `${landingUrl}${sep}ref=${encodeURIComponent(code)}`;
}

export async function getHomeData(actor: {
  memberId: string;
  role: Role | null;
}): Promise<HomeData> {
  const meta = await getAppMeta();
  const seasonId = meta.currentSeasonId;
  const [memberSnap, seasonSnap, boardSnap, missionSnap] = await Promise.all([
    members().doc(actor.memberId).get(),
    seasonId ? seasons().doc(seasonId).get() : null,
    seasonId ? boards().doc(seasonId).get() : null,
    missions().where("status", "==", "open").limit(5).get(),
  ]);
  if (!memberSnap.exists) {
    throw new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  }
  const m = memberState(memberSnap);
  const doc = memberSnap.data() as Partial<MemberDoc>;
  const status = statusFor(m.karma, meta.config.statuses);
  const now = Date.now();

  const season = seasonSnap ? seasonState(seasonSnap) : null;
  const board = sortedBoard(boardSnap?.data());
  const place = board.findIndex((r) => r.id === m.id);
  const lead =
    season && m.house
      ? season.score[m.house].sum - season.score[m.house === "circles" ? "spikes" : "circles"].sum
      : null;

  // The mission to show: an open one from the current season, soonest deadline.
  const open = missionSnap.docs
    .map((d) => ({
      id: d.id,
      ...(d.data() as { title?: string; reward?: number; closesAt?: Timestamp; seasonId?: string }),
    }))
    .filter((x) => (x.closesAt?.toMillis() ?? 0) > now && (!x.seasonId || x.seasonId === seasonId))
    .sort((a, b) => (a.closesAt?.toMillis() ?? 0) - (b.closesAt?.toMillis() ?? 0))[0];
  let mission: HomeData["mission"] = null;
  if (open) {
    const sub = await submissions().doc(`${open.id}_${m.id}`).get();
    const st = sub.data()?.status as string | undefined;
    mission = {
      id: open.id,
      title: open.title ?? "",
      reward: open.reward ?? meta.config.amounts.mission,
      closesAt: open.closesAt?.toMillis() ?? 0,
      done: st === "approved" || st === "best" || st === "pending",
    };
  }

  return {
    name: m.name,
    house: m.house,
    karma: m.karma,
    status: {
      name: status.current.name,
      index: status.index,
      nextMin: status.next?.min ?? null,
      progress: status.progress,
    },
    weekKarma: m.weekKey === weekKey(now, meta.config.timezone) ? m.weekKarma : 0,
    rank: place >= 0 ? place + 1 : null,
    missions: m.missions,
    lead,
    mission,
    referral: doc.familyCode
      ? {
          code: doc.familyCode,
          url: referralUrl(meta.config.referral.landingUrl, doc.familyCode),
          discountText: meta.config.referral.discountText,
        }
      : null,
    role: actor.role,
  };
}

export async function getHousesData(actor: {
  memberId: string | null;
  house: House | null;
}): Promise<HousesData> {
  const meta = await getAppMeta();
  const empty = { circles: { sum: 0, active: 0 }, spikes: { sum: 0, active: 0 } };
  if (!meta.currentSeasonId) {
    return {
      season: null,
      score: empty,
      myHouse: actor.house,
      me: null,
      top: [],
      total: 0,
      recent: [],
    };
  }
  const [seasonSnap, boardSnap] = await Promise.all([
    seasons().doc(meta.currentSeasonId).get(),
    boards().doc(meta.currentSeasonId).get(),
  ]);
  const season = seasonState(seasonSnap);
  if (!season) {
    return {
      season: null,
      score: empty,
      myHouse: actor.house,
      me: null,
      top: [],
      total: 0,
      recent: [],
    };
  }
  const doc = seasonSnap.data() as Partial<SeasonDoc>;
  const start = doc.startsAt?.toMillis() ?? Date.now();
  const end = doc.endsAt?.toMillis() ?? start + WEEK_MS;
  const weeks = Math.max(1, Math.ceil((end - start) / WEEK_MS));
  const week = Math.min(weeks, Math.max(1, Math.floor((Date.now() - start) / WEEK_MS) + 1));

  const board = sortedBoard(boardSnap.data());
  const place = actor.memberId ? board.findIndex((r) => r.id === actor.memberId) : -1;
  return {
    season: { title: season.title, type: season.type, week, weeks },
    score: season.score,
    myHouse: actor.house,
    me: actor.memberId
      ? { rank: place >= 0 ? place + 1 : null, karma: place >= 0 ? board[place]!.karma : 0 }
      : null,
    top: board.slice(0, TOP_ROWS),
    total: board.length,
    recent: season.recent,
  };
}
