// The scoring rules, as pure functions: no Firestore, no clock, no randomness.
// `award.ts` reads state inside a transaction, calls these to get a plan, and
// writes the plan back. Everything that can go wrong with points is decided
// here, so it can be tested without a database (see tests/karma.test.ts).
import type { House } from "./app-entry";
import type { CapRule, StatusLevel } from "./karma-config";

export type LedgerKind =
  | "program" // took part in a camp shift / trip — lifetime Karma only
  | "camp" // awarded by staff during a shift
  | "mission" // weekly mission accepted
  | "referral" // an invited friend paid the deposit
  | "kudos" // thanks from another member
  | "bonus" // anything else staff decide to reward
  | "reversal"; // cancels an earlier entry

export interface HouseScore {
  /** Points counted for the House this season. */
  sum: number;
  /** Members who earned at least one point this season. */
  active: number;
}

export interface RecentEvent {
  text: string;
  house: House;
  amount: number;
  at: number;
}

export interface SeasonState {
  id: string;
  type: "camp" | "online";
  title: string;
  cap: CapRule;
  score: Record<House, HouseScore>;
  /** Last few score-changing events, newest first (for the Houses screen). */
  recent: RecentEvent[];
}

export interface MemberState {
  id: string;
  name: string;
  house: House | null;
  /** Lifetime Karma. Never spent, never expires. */
  karma: number;
  /** Season the `seasonKarma` belongs to. A different current season means 0. */
  seasonId: string | null;
  seasonKarma: number;
  /** Cap period the `capUsed` belongs to (a day or an ISO week). */
  capKey: string | null;
  capUsed: number;
  weekKey: string | null;
  weekKarma: number;
  missions: number;
}

export interface LedgerEntry {
  memberId: string | null;
  house: House | null;
  /** Change to the member's Karma (0 for House-only awards). */
  amount: number;
  /** Change to the House's season score. */
  toHouse: number;
  /** How much of `toHouse` was charged against the member's cap. */
  capDelta: number;
  kind: LedgerKind;
  seasonId: string | null;
  capKey: string | null;
  reason: string;
  ref: string | null;
  by: number;
  at: number;
  reverses: string | null;
}

export interface AwardInput {
  /** Exactly one of memberId / house. */
  memberId?: string;
  house?: House;
  amount: number;
  kind: Exclude<LedgerKind, "reversal">;
  reason: string;
  ref?: string;
  by: number;
  at: number;
  /** Count the full amount for the House regardless of the cap. */
  bypassCap?: boolean;
}

export interface AwardPlan {
  entry: LedgerEntry;
  /** Member after the award, or null for a House-only award. */
  member: MemberState | null;
  /** Season after the award, or null when nothing seasonal changed. */
  season: SeasonState | null;
  /** Set when the member crossed into a higher status. */
  statusUp: StatusLevel | null;
}

const RECENT_LIMIT = 5;

export class KarmaError extends Error {
  constructor(
    public code:
      | "bad_amount"
      | "bad_target"
      | "no_member"
      | "no_season"
      | "no_house"
      | "already_reversed",
    message: string,
  ) {
    super(message);
    this.name = "KarmaError";
  }
}

// ---- time ---------------------------------------------------------------

/** Calendar date of an instant in a time zone. */
export function localDate(at: number, timezone: string): { y: number; m: number; d: number } {
  const text = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at));
  const [y, m, d] = text.split("-").map(Number);
  return { y: y!, m: m!, d: d! };
}

export function dayKey(at: number, timezone: string): string {
  const { y, m, d } = localDate(at, timezone);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** ISO-8601 week (Monday start), e.g. "2027-W09". */
export function weekKey(at: number, timezone: string): string {
  const { y, m, d } = localDate(at, timezone);
  const date = new Date(Date.UTC(y, m - 1, d));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday); // Thursday of this week
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function capKeyFor(rule: CapRule, at: number, timezone: string): string {
  return rule.period === "day" ? dayKey(at, timezone) : weekKey(at, timezone);
}

// ---- statuses -----------------------------------------------------------

export interface StatusInfo {
  index: number;
  current: StatusLevel;
  next: StatusLevel | null;
  /** 0..1 progress from the current threshold to the next. */
  progress: number;
}

export function statusFor(karma: number, levels: StatusLevel[]): StatusInfo {
  let index = 0;
  for (let i = 0; i < levels.length; i++) {
    if (karma >= levels[i]!.min) index = i;
  }
  const current = levels[index]!;
  const next = levels[index + 1] ?? null;
  const progress = next
    ? Math.min(1, Math.max(0, (karma - current.min) / (next.min - current.min)))
    : 1;
  return { index, current, next, progress };
}

// ---- awards -------------------------------------------------------------

/** Season counters carried on the member start from zero in a new season. */
function inSeason(member: MemberState, season: SeasonState | null): MemberState {
  if (!season || member.seasonId === season.id) return member;
  return { ...member, seasonId: season.id, seasonKarma: 0, capKey: null, capUsed: 0 };
}

function withScore(
  season: SeasonState,
  house: House,
  change: { sum?: number; active?: number },
): SeasonState {
  const before = season.score[house];
  return {
    ...season,
    score: {
      ...season.score,
      [house]: {
        sum: before.sum + (change.sum ?? 0),
        active: Math.max(0, before.active + (change.active ?? 0)),
      },
    },
  };
}

/**
 * Decide what an award changes.
 *
 * - A House award adds the full amount to the House's season score.
 * - A member award always adds the full amount to lifetime Karma. During a
 *   season it also adds to the member's season Karma, and to the House score
 *   up to the per-person cap — so the team decides the season, not one hero.
 * - "program" Karma is lifetime only (otherwise the bigger House would win on
 *   headcount), and "referral" Karma doesn't count for the House through the
 *   member: the House gets its own separate, uncapped referral entry.
 */
export function planAward(
  member: MemberState | null,
  season: SeasonState | null,
  input: AwardInput,
  opts: { timezone: string; statuses: StatusLevel[] },
): AwardPlan {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new KarmaError("bad_amount", "amount must be a positive integer");
  }
  if (!!input.memberId === !!input.house) {
    throw new KarmaError("bad_target", "give exactly one of memberId or house");
  }

  const base = {
    kind: input.kind,
    reason: input.reason,
    ref: input.ref ?? null,
    by: input.by,
    at: input.at,
    reverses: null,
  };

  // House-only award.
  if (input.house) {
    if (!season) throw new KarmaError("no_season", "a House award needs an active season");
    const next = withScore(season, input.house, { sum: input.amount });
    next.recent = [
      { text: input.reason, house: input.house, amount: input.amount, at: input.at },
      ...season.recent,
    ].slice(0, RECENT_LIMIT);
    return {
      entry: {
        ...base,
        memberId: null,
        house: input.house,
        amount: 0,
        toHouse: input.amount,
        capDelta: 0,
        seasonId: season.id,
        capKey: null,
      },
      member: null,
      season: next,
      statusUp: null,
    };
  }

  if (!member) throw new KarmaError("no_member", "member not found");

  const seasonal = season !== null && input.kind !== "program";
  let m = seasonal ? inSeason(member, season) : { ...member };
  let nextSeason: SeasonState | null = null;
  let toHouse = 0;
  let capDelta = 0;
  let capKey: string | null = null;

  const before = statusFor(m.karma, opts.statuses);
  m = { ...m, karma: m.karma + input.amount };

  const wk = weekKey(input.at, opts.timezone);
  m.weekKarma = (m.weekKey === wk ? m.weekKarma : 0) + input.amount;
  m.weekKey = wk;
  if (input.kind === "mission") m.missions += 1;

  if (seasonal && season) {
    const wasIdle = m.seasonKarma === 0;
    m.seasonKarma += input.amount;

    if (m.house) {
      capKey = capKeyFor(season.cap, input.at, opts.timezone);
      const used = m.capKey === capKey ? m.capUsed : 0;
      if (input.kind !== "referral") {
        if (input.bypassCap) {
          toHouse = input.amount;
        } else {
          toHouse = Math.min(input.amount, Math.max(0, season.cap.amount - used));
          capDelta = toHouse;
        }
      }
      m.capKey = capKey;
      m.capUsed = used + capDelta;

      nextSeason = withScore(season, m.house, { sum: toHouse, active: wasIdle ? 1 : 0 });
      if (toHouse > 0) {
        nextSeason.recent = [
          { text: `${m.name}: ${input.reason}`, house: m.house, amount: toHouse, at: input.at },
          ...season.recent,
        ].slice(0, RECENT_LIMIT);
      }
    }
  }

  const after = statusFor(m.karma, opts.statuses);
  return {
    entry: {
      ...base,
      memberId: m.id,
      house: m.house,
      amount: input.amount,
      toHouse,
      capDelta,
      seasonId: seasonal && season ? season.id : null,
      capKey,
    },
    member: m,
    season: nextSeason,
    statusUp: after.index > before.index ? after.current : null,
  };
}

/**
 * Cancel an earlier entry with an opposite one. The original stays in the
 * ledger untouched. `season` must be the entry's own season (or null if that
 * season is closed or the entry had none) — a closed season's score is history.
 */
export function planReversal(
  entryId: string,
  entry: LedgerEntry,
  member: MemberState | null,
  season: SeasonState | null,
  by: number,
  at: number,
  timezone: string,
): AwardPlan {
  if (entry.kind === "reversal") {
    throw new KarmaError("already_reversed", "a reversal cannot be reversed");
  }
  const reversal: LedgerEntry = {
    memberId: entry.memberId,
    house: entry.house,
    amount: -entry.amount,
    toHouse: -entry.toHouse,
    capDelta: -entry.capDelta,
    kind: "reversal",
    seasonId: entry.seasonId,
    capKey: entry.capKey,
    reason: entry.reason,
    ref: entry.ref,
    by,
    at,
    reverses: entryId,
  };

  let m: MemberState | null = null;
  let nextSeason: SeasonState | null = null;
  const liveSeason = season && season.id === entry.seasonId ? season : null;

  if (entry.memberId) {
    if (!member) throw new KarmaError("no_member", "member not found");
    m = { ...member, karma: member.karma - entry.amount };
    if (entry.kind === "mission") m.missions = Math.max(0, m.missions - 1);
    if (m.weekKey && m.weekKey === weekKey(entry.at, timezone)) {
      m.weekKarma = Math.max(0, m.weekKarma - entry.amount);
    }
    let becameIdle = false;
    if (entry.seasonId && m.seasonId === entry.seasonId) {
      const beforeSeason = m.seasonKarma;
      m.seasonKarma = Math.max(0, m.seasonKarma - entry.amount);
      becameIdle = beforeSeason > 0 && m.seasonKarma === 0;
      if (entry.capKey && m.capKey === entry.capKey) {
        m.capUsed = Math.max(0, m.capUsed - entry.capDelta);
      }
    }
    if (liveSeason && entry.house) {
      nextSeason = withScore(liveSeason, entry.house, {
        sum: -entry.toHouse,
        active: becameIdle ? -1 : 0,
      });
    }
  } else if (liveSeason && entry.house) {
    nextSeason = withScore(liveSeason, entry.house, { sum: -entry.toHouse });
  }

  return { entry: reversal, member: m, season: nextSeason, statusUp: null };
}
