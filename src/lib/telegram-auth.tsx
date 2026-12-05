import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { getTelegramWebApp, type TelegramWebAppUser } from "./telegram";
import type { AppEntryResult, Role } from "./app-entry";
import { enterApp } from "../server/entry";

/** Reason shown on the "couldn't verify" screen for on-device diagnosis. */
export type EntryReason =
  | "invalid_signature"
  | "empty_init_data"
  | "stale"
  | "no_token"
  | "firebase_init_failed"
  | "request_failed"
  | "timed_out";

interface TelegramAuthState {
  /** Raw Telegram user, or null when not running inside Telegram. */
  telegramUser: TelegramWebAppUser | null;
  /** True once the client has checked for the Telegram WebApp. */
  ready: boolean;
  /** True when running inside the Telegram Mini App environment. */
  isTelegram: boolean;
  /**
   * Local preview: outside Telegram in a dev build the screens render with
   * sample data so they can be worked on in a normal browser. Never true in
   * production.
   */
  demo: boolean;
  /** Server-verified entry result (status + House), or null until resolved. */
  entry: AppEntryResult | null;
  /** Session token for server functions; null until entry succeeds. */
  session: string | null;
  role: Role | null;
  /** Why the entry flow resolved WITHOUT a verified result (error screen). */
  entryReason: EntryReason | null;
  /** Optional short, non-secret hint accompanying entryReason. */
  entryDetail: string | null;
  entryLoading: boolean;
  /**
   * True once the entry flow has reached a terminal state — success, error, OR
   * missing/empty initData. The gate uses this so it can never hang.
   */
  entryResolved: boolean;
}

const TelegramAuthContext = createContext<TelegramAuthState | null>(null);

export function TelegramAuthProvider({ children }: { children: ReactNode }) {
  const [telegramUser, setTelegramUser] = useState<TelegramWebAppUser | null>(null);
  const [ready, setReady] = useState(false);
  const [entry, setEntry] = useState<AppEntryResult | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [entryReason, setEntryReason] = useState<EntryReason | null>(null);
  const [entryDetail, setEntryDetail] = useState<string | null>(null);
  const [entryLoading, setEntryLoading] = useState(false);
  const [entryResolved, setEntryResolved] = useState(false);

  // Telegram's SDK only exists in the browser, so reading it after mount keeps
  // SSR and the first client render identical — no hydration drift.
  useEffect(() => {
    const webApp = getTelegramWebApp();
    if (!webApp) {
      console.log("[auth] no Telegram WebApp — running outside Telegram");
      setReady(true);
      setEntryResolved(true);
      return;
    }

    const tgUser = webApp.initDataUnsafe?.user ?? null;
    const rawInitData = webApp.initData || "";
    setTelegramUser(tgUser);
    setReady(true);

    try {
      webApp.ready();
      webApp.expand();
      webApp.setHeaderColor?.("#EFF6F7");
      webApp.setBackgroundColor?.("#EFF6F7");
    } catch (err) {
      console.warn("[auth] WebApp setup threw", err);
    }

    // Run the server-side first-login flow with the signed initData. This
    // registers the user, resolves status/House and returns a session token.
    setEntryLoading(true);
    let settled = false;
    const finalize = () => {
      setEntryLoading(false);
      setEntryResolved(true);
    };
    // Safety net: a hung request must not leave the gate on "loading" forever.
    const timer = setTimeout(() => {
      if (settled) return;
      console.error("[auth] enterApp timed out after 12s");
      setEntryReason("timed_out");
      finalize();
    }, 12000);

    enterApp({ data: rawInitData })
      .then((result) => {
        if (result.ok) {
          setEntry({
            status: result.status,
            house: result.house,
            memberId: result.memberId,
            codeProblem: result.codeProblem,
          });
          setSession(result.session);
          setRole(result.role);
        } else {
          console.warn(`[auth] entry not ok — reason=${result.reason}`, result.detail ?? "");
          setEntryReason(result.reason);
          setEntryDetail(result.detail ?? null);
        }
      })
      .catch((err) => {
        console.error("[auth] enterApp request failed:", err);
        setEntryReason("request_failed");
      })
      .finally(() => {
        settled = true;
        clearTimeout(timer);
        finalize();
      });
  }, []);

  const value = useMemo<TelegramAuthState>(
    () => ({
      telegramUser,
      ready,
      isTelegram: telegramUser != null,
      demo: ready && telegramUser == null && import.meta.env.DEV,
      entry,
      session,
      role,
      entryReason,
      entryDetail,
      entryLoading,
      entryResolved,
    }),
    [
      telegramUser,
      ready,
      entry,
      session,
      role,
      entryReason,
      entryDetail,
      entryLoading,
      entryResolved,
    ],
  );

  return <TelegramAuthContext.Provider value={value}>{children}</TelegramAuthContext.Provider>;
}

export function useTelegramAuth(): TelegramAuthState {
  const ctx = useContext(TelegramAuthContext);
  if (!ctx) {
    throw new Error("useTelegramAuth must be used within a TelegramAuthProvider");
  }
  return ctx;
}
