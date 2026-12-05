// Tunable game settings. Defaults live here; `meta/app.config` in Firestore can
// override any of them without a deploy. Safe to import from client and server.

export interface CapRule {
  /** Period the per-person cap resets on. */
  period: "day" | "week";
  /** Max points one person can contribute to their House per period. */
  amount: number;
}

export interface StatusLevel {
  /** Lifetime Karma needed to reach this status. */
  min: number;
  name: string;
}

export interface KarmaConfig {
  /** Day/week boundaries for caps are computed in this time zone. */
  timezone: string;
  amounts: {
    /** Lifetime Karma for taking part in a program (camp shift, trip). */
    program: number;
    mission: number;
    missionBest: number;
    /** Friend paid the deposit: Karma for the member who invited. */
    referralMember: number;
    /** …and points for their House (not subject to the cap). */
    referralHouse: number;
  };
  /** Quick amounts on the team screen. */
  staffAmounts: number[];
  caps: { camp: CapRule; online: CapRule };
  /** Ascending by `min`. Index 0 is the starting status. */
  statuses: StatusLevel[];
  referral: {
    /** An invited friend joins the inviter's House. */
    sameHouse: boolean;
    /** Bonus applies for every invited friend, not only the first. */
    perFriend: boolean;
    /** Landing page the share link points to; `?ref=CODE` is appended. */
    landingUrl: string;
    /** Shown in share texts, e.g. "50 €". */
    discountText: string;
  };
  /** Starting points in the camp cup for the House that won the online season. */
  carryBonus: number;
}

export const DEFAULT_CONFIG: KarmaConfig = {
  timezone: "Europe/Kyiv",
  amounts: {
    program: 1000,
    mission: 50,
    missionBest: 100,
    referralMember: 500,
    referralHouse: 300,
  },
  staffAmounts: [10, 25, 50, 100],
  caps: { camp: { period: "day", amount: 150 }, online: { period: "week", amount: 300 } },
  // Names past "Пойнтер" are placeholders until the owner picks them.
  statuses: [
    { min: 0, name: "Новачок" },
    { min: 1000, name: "Пойнтер" },
    { min: 2000, name: "Пойнтер II" },
    { min: 4000, name: "Пойнтер III" },
    { min: 7000, name: "Легенда" },
  ],
  referral: {
    sameHouse: true,
    perFriend: true,
    landingUrl: "https://croatia.pointcamp.com.ua",
    discountText: "50 €",
  },
  carryBonus: 500,
};

/** Shallow-per-section merge of stored overrides onto the defaults. */
export function mergeConfig(overrides: unknown): KarmaConfig {
  if (typeof overrides !== "object" || overrides === null) return DEFAULT_CONFIG;
  const o = overrides as Partial<KarmaConfig>;
  return {
    timezone: typeof o.timezone === "string" ? o.timezone : DEFAULT_CONFIG.timezone,
    amounts: { ...DEFAULT_CONFIG.amounts, ...(o.amounts ?? {}) },
    staffAmounts: Array.isArray(o.staffAmounts) ? o.staffAmounts : DEFAULT_CONFIG.staffAmounts,
    caps: {
      camp: { ...DEFAULT_CONFIG.caps.camp, ...(o.caps?.camp ?? {}) },
      online: { ...DEFAULT_CONFIG.caps.online, ...(o.caps?.online ?? {}) },
    },
    statuses:
      Array.isArray(o.statuses) && o.statuses.length > 0
        ? [...o.statuses].sort((a, b) => a.min - b.min)
        : DEFAULT_CONFIG.statuses,
    referral: { ...DEFAULT_CONFIG.referral, ...(o.referral ?? {}) },
    carryBonus: typeof o.carryBonus === "number" ? o.carryBonus : DEFAULT_CONFIG.carryBonus,
  };
}
