// Shapes returned by the server functions in src/server/api.ts.
// Runtime-free: safe to import from both client and server.
import type { House, Role } from "./app-entry";
import type { RecentEvent } from "./karma";

export interface HomeData {
  name: string;
  house: House | null;
  karma: number;
  status: { name: string; index: number; nextMin: number | null; progress: number };
  /** Karma earned this ISO week. */
  weekKarma: number;
  /** Place in the season ranking, or null if no points yet / no season. */
  rank: number | null;
  missions: number;
  /** House standing for the mascot's mood: positive = ahead, negative = behind. */
  lead: number | null;
  mission: {
    id: string;
    title: string;
    reward: number;
    closesAt: number;
    done: boolean;
  } | null;
  referral: { code: string; url: string | null; discountText: string } | null;
  role: Role | null;
}

export interface BoardRow {
  id: string;
  name: string;
  house: House;
  karma: number;
}

export interface HousesData {
  season: { title: string; type: "camp" | "online"; week: number; weeks: number } | null;
  score: Record<House, { sum: number; active: number }>;
  myHouse: House | null;
  me: { rank: number | null; karma: number } | null;
  top: BoardRow[];
  total: number;
  recent: RecentEvent[];
}

export interface RosterMember {
  id: string;
  name: string;
  house: House | null;
}

export interface AwardReceipt {
  entryId: string;
  /** True when this exact award had already been recorded (double tap). */
  duplicate: boolean;
  label: string;
  amount: number;
  toHouse: number;
  statusUp: string | null;
}
