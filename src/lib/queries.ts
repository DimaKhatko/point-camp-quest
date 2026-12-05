// Data hooks for the screens. Inside Telegram they call the server functions
// with the session token; in a local dev preview (no Telegram) they return
// sample data so the screens can be designed in a normal browser.
import { useQuery } from "@tanstack/react-query";

import { useTelegramAuth } from "./telegram-auth";
import type { HomeData, HousesData, RosterMember } from "./api-types";
import { getHome, getHouses, staffRoster } from "../server/api";

const DEMO_HOME: HomeData = {
  name: "Марк",
  house: "spikes",
  karma: 1240,
  status: { name: "Пойнтер", index: 1, nextMin: 2000, progress: 0.24 },
  weekKarma: 190,
  rank: 7,
  missions: 3,
  lead: 290,
  mission: {
    id: "demo",
    title: "Форма твого Дому",
    reward: 50,
    closesAt: Date.now() + 3 * 86_400_000,
    done: false,
  },
  referral: {
    code: "MARK27",
    url: "https://croatia.pointcamp.com.ua?ref=MARK27",
    discountText: "50 €",
  },
  role: "owner",
};

const DEMO_HOUSES: HousesData = {
  season: { title: "Сезон 2027", type: "online", week: 9, weeks: 26 },
  score: { circles: { sum: 4820, active: 19 }, spikes: { sum: 5110, active: 21 } },
  myHouse: "spikes",
  me: { rank: 7, karma: 240 },
  top: [
    { id: "1", name: "Соля", house: "circles", karma: 410 },
    { id: "2", name: "Тимур", house: "spikes", karma: 380 },
    { id: "3", name: "Аня", house: "circles", karma: 355 },
    { id: "4", name: "Остап", house: "spikes", karma: 300 },
    { id: "5", name: "Злата", house: "circles", karma: 290 },
    { id: "6", name: "Давид", house: "spikes", karma: 260 },
    { id: "7", name: "Марк", house: "spikes", karma: 240 },
  ],
  total: 40,
  recent: [
    { text: "Дуель тижня", house: "spikes", amount: 200, at: Date.now() - 3_600_000 },
    { text: "Point Live: квіз", house: "circles", amount: 150, at: Date.now() - 86_400_000 },
  ],
};

const DEMO_ROSTER: { members: RosterMember[]; amounts: number[] } = {
  members: DEMO_HOUSES.top.map((r) => ({ id: r.id, name: r.name, house: r.house })),
  amounts: [10, 25, 50, 100],
};

export function useHome() {
  const { session, demo } = useTelegramAuth();
  return useQuery({
    queryKey: ["home", session],
    enabled: demo || !!session,
    queryFn: () => (demo ? DEMO_HOME : getHome({ data: { token: session! } })),
    staleTime: 15_000,
  });
}

/** Polled while the screen is open so the score moves live during camp. */
export function useHouses() {
  const { session, demo } = useTelegramAuth();
  return useQuery({
    queryKey: ["houses", session],
    enabled: demo || !!session,
    queryFn: () => (demo ? DEMO_HOUSES : getHouses({ data: { token: session! } })),
    refetchInterval: demo ? false : 20_000,
    refetchIntervalInBackground: false,
  });
}

export function useRoster() {
  const { session, demo, role } = useTelegramAuth();
  return useQuery({
    queryKey: ["roster", session],
    enabled: demo || (!!session && !!role),
    queryFn: () => (demo ? DEMO_ROSTER : staffRoster({ data: { token: session! } })),
    staleTime: 60_000,
  });
}
