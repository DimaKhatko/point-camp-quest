import { Link, useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useTelegramAuth } from "../lib/telegram-auth";

/**
 * Phone-width frame with a floating glass tab bar. Glass sits on the control
 * layer only; all text lives on solid surfaces.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { role, demo } = useTelegramAuth();
  const tabs = [
    { to: "/", label: "Я" },
    { to: "/houses", label: "Доми" },
    ...(role || demo ? [{ to: "/team", label: "Команда" }] : []),
  ] as const;

  return (
    <div className="flex min-h-dvh w-full justify-center bg-background">
      <div className="relative min-h-dvh w-full max-w-[430px]">
        <main className="min-h-dvh pb-28">{children}</main>
        <nav
          aria-label="Розділи"
          className="pointer-events-none fixed bottom-[calc(18px+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-full max-w-[430px] -translate-x-1/2 justify-center"
        >
          <ul className="glass pointer-events-auto flex gap-1 rounded-[34px] p-1.5 shadow-[0_10px_30px_rgb(16_36_58/0.16)]">
            {tabs.map((t) => {
              const active = pathname === t.to;
              return (
                <li key={t.to}>
                  <Link
                    to={t.to}
                    aria-current={active ? "page" : undefined}
                    className={`flex h-[52px] items-center rounded-[28px] px-6 text-[15px] font-bold ${
                      active ? "bg-ink text-white" : "text-ink"
                    }`}
                  >
                    {t.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
