import type { ReactNode } from "react";

import { Mascot } from "./karma/Mascot";
import { useTelegramAuth } from "../lib/telegram-auth";
import type { AppEntryResult, CodeProblem, Role } from "../lib/app-entry";

const BOT_USERNAME = import.meta.env.VITE_BOT_USERNAME ?? "PointCampSagaBot";

export type GateView = "app" | "loading" | "error" | "pending" | "rejected" | "outside";

/**
 * Pure gate decision. Returns "loading" ONLY while the entry flow hasn't
 * reached a terminal state — so once `entryResolved` is true (which the
 * provider guarantees in every path) it can never return "loading".
 */
export function resolveGateView(state: {
  isTelegram: boolean;
  demo: boolean;
  entryLoading: boolean;
  entryResolved: boolean;
  entry: AppEntryResult | null;
  role: Role | null;
}): GateView {
  if (!state.entryResolved || state.entryLoading) return "loading";
  if (!state.isTelegram) return state.demo ? "app" : "outside";
  if (state.entry === null) return "error";
  // The team gets in regardless of their own participant status.
  if (state.role) return "app";
  if (state.entry.status === "pending") return "pending";
  if (state.entry.status === "rejected") return "rejected";
  return "app";
}

const CODE_PROBLEM: Record<CodeProblem, string> = {
  unknown_code: "Такого коду немає. Перевір, чи це QR з твоєї картки Дому.",
  code_used: "Цей код уже прив'язаний до іншого акаунта Telegram.",
  not_allowed: "Цей код поки не активний. Напиши вожатому — розберемося.",
};

function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col items-center justify-center gap-5 bg-background px-7 text-center text-ink">
      {children}
    </div>
  );
}

/**
 * Gates the app by server-verified status.
 * - active participant or team member → the app
 * - pending → how to get in (scan the House card, or ask a counsellor)
 * - rejected → neutral "closed"
 * - outside Telegram → pointer to the bot (a dev build shows the app on sample data)
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const auth = useTelegramAuth();
  const view = resolveGateView(auth);

  switch (view) {
    case "loading":
      return (
        <Screen>
          <div className="flex items-end gap-2">
            <Mascot house="circles" mood="calm" size={72} className="mascot-bob" />
            <Mascot
              house="spikes"
              mood="calm"
              size={72}
              className="mascot-bob [animation-delay:0.4s]"
            />
          </div>
          <p className="text-sm font-semibold text-muted-foreground">Шукаємо твій Дім…</p>
        </Screen>
      );
    case "outside":
      return (
        <Screen>
          <Mascot house="spikes" mood="happy" size={110} />
          <h1 className="text-2xl font-extrabold tracking-tight">Point Karma живе в Telegram</h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Відкрий гру через нашого бота — там твій Дім, Карма і місії.
          </p>
          <a
            href={`https://t.me/${BOT_USERNAME}`}
            className="tactile flex min-h-14 items-center rounded-[20px] bg-action px-7 text-[17px] font-extrabold text-white"
          >
            Відкрити бота
          </a>
        </Screen>
      );
    case "error":
      return (
        <Screen>
          <Mascot house="circles" mood="determined" size={110} />
          <h1 className="text-2xl font-extrabold tracking-tight">Не вдалося впізнати тебе</h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Закрий гру й відкрий її знову через бота @{BOT_USERNAME}.
          </p>
          <p className="text-xs text-muted-foreground">
            Код помилки: {auth.entryReason ?? "unknown"}
            {auth.entryDetail ? ` · ${auth.entryDetail}` : ""}
          </p>
        </Screen>
      );
    case "pending": {
      const problem = auth.entry?.codeProblem;
      return (
        <Screen>
          <div className="flex items-end gap-2">
            <Mascot house="circles" mood="happy" size={84} />
            <Mascot house="spikes" mood="happy" size={84} />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight">Ще один крок</h1>
          {problem && (
            <p className="rounded-2xl bg-surface px-4 py-3 text-[15px] font-semibold leading-snug">
              {CODE_PROBLEM[problem]}
            </p>
          )}
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Щоб увійти в гру, відскануй QR зі своєї картки Дому. Немає картки? Напиши вожатому — він
            додасть тебе вручну.
          </p>
          <p className="font-hand -rotate-2 text-2xl">твій Дім уже чекає</p>
        </Screen>
      );
    }
    case "rejected":
      return (
        <Screen>
          <h1 className="text-2xl font-extrabold tracking-tight">Доступ закрито</h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Якщо це помилка, напиши нам у Telegram: @point_camp.
          </p>
        </Screen>
      );
    case "app":
      return <>{children}</>;
  }
}
