import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { HOUSE_BG, HOUSE_NAME, HouseMark, Mascot, Scribble } from "../components/karma/Mascot";
import type { HousesData } from "../lib/api-types";
import type { House } from "../lib/app-entry";
import { num, plural } from "../lib/format";
import { useHouses } from "../lib/queries";

export const Route = createFileRoute("/houses")({
  component: HousesPage,
});

function HousesPage() {
  const houses = useHouses();
  if (houses.isPending)
    return <p className="px-6 pt-10 text-sm text-muted-foreground">Завантажуємо…</p>;
  if (houses.isError || !houses.data) {
    return <p className="px-6 pt-10 text-[15px] font-semibold">Не вдалося завантажити рахунок.</p>;
  }
  return <Houses data={houses.data} />;
}

/**
 * The screen IS the score: the two House colours share the height in
 * proportion to their points, so the boundary moves as the season goes.
 * Your own House is always the lower half — closer to the thumb.
 */
function Houses({ data }: { data: HousesData }) {
  const [open, setOpen] = useState(false);
  const mine: House = data.myHouse ?? "spikes";
  const rival: House = mine === "spikes" ? "circles" : "spikes";
  const a = data.score[rival].sum;
  const b = data.score[mine].sum;
  const total = a + b;
  // Keep both halves readable however lopsided the score is.
  const rivalShare = total === 0 ? 50 : Math.min(62, Math.max(38, (a / total) * 100));
  const lead = b - a;

  return (
    <div className="relative -mb-28 flex min-h-dvh flex-col text-ink">
      <section
        className={`relative px-6 pb-10 pt-[22px] ${HOUSE_BG[rival]}`}
        style={{ minHeight: `${rivalShare}dvh` }}
      >
        <div className="flex items-center justify-between">
          <h1 className="text-[22px] font-extrabold tracking-tight">Доми</h1>
          {data.season && (
            <span className="rounded-[14px] bg-ink px-3 py-1.5 text-xs font-bold text-white">
              {data.season.title}
            </span>
          )}
        </div>
        <HouseBlock house={rival} score={data.score[rival]} mine={false} big={false} />
        <Mascot
          house={rival}
          mood={lead > 0 ? "determined" : lead < 0 ? "happy" : "calm"}
          size={112}
          className="absolute bottom-6 right-5"
        />
      </section>

      <div
        className="pointer-events-none absolute inset-x-0 z-10 flex justify-center"
        style={{ top: `calc(${rivalShare}dvh - 18px)` }}
      >
        <p className="rounded-[18px] bg-ink px-4 py-2.5 text-xs font-bold text-white">
          {data.season
            ? data.season.type === "online"
              ? `тиждень ${data.season.week} з ${data.season.weeks}`
              : "кубок зміни"
            : "сезон ще не почався"}
        </p>
      </div>

      <section className={`relative flex-1 px-6 pb-48 pt-9 ${HOUSE_BG[mine]}`}>
        <HouseBlock house={mine} score={data.score[mine]} mine={data.myHouse !== null} big />
        {total > 0 && (
          <div className="mt-3 flex w-fit -rotate-3 flex-col">
            <span className="font-hand text-[26px]">
              {lead > 0
                ? `тримаємо відрив +${num(lead)}`
                : lead < 0
                  ? `наздоженемо! −${num(-lead)}`
                  : "порівну!"}
            </span>
            <Scribble width={180} />
          </div>
        )}
        <Mascot
          house={mine}
          mood={lead > 0 ? "happy" : lead < 0 ? "determined" : "calm"}
          size={118}
          className="mascot-bob absolute right-4 top-8"
        />
      </section>

      <button
        type="button"
        onClick={() => setOpen(true)}
        className="glass fixed bottom-[calc(92px+env(safe-area-inset-bottom))] left-1/2 z-30 flex min-h-[62px] w-[calc(min(100vw,430px)-32px)] -translate-x-1/2 items-center justify-between rounded-3xl pl-[18px] pr-3 text-left"
      >
        <span className="flex flex-col gap-0.5">
          <span className="text-[15px] font-extrabold">Рейтинг сезону</span>
          <span className="text-xs font-semibold">
            {data.me?.rank
              ? `ти ${data.me.rank}-й із ${data.total}`
              : `${data.total} ${plural(data.total, "учасник", "учасники", "учасників")} з балами`}
          </span>
        </span>
        <span className="flex size-10 items-center justify-center rounded-full bg-ink">
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#fff"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 15l6-6 6 6" />
          </svg>
        </span>
      </button>

      {open && <RankingSheet data={data} onClose={() => setOpen(false)} />}
    </div>
  );
}

function HouseBlock({
  house,
  score,
  mine,
  big,
}: {
  house: House;
  score: { sum: number; active: number };
  mine: boolean;
  big: boolean;
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${big ? "" : "mt-6"}`}>
      <p className="text-[13px] font-extrabold tracking-[0.12em]">
        {HOUSE_NAME[house].toUpperCase()}
        {mine ? " · ТВОЇ" : ""}
      </p>
      <p className={`font-display font-black leading-none ${big ? "text-[62px]" : "text-[52px]"}`}>
        {num(score.sum)}
      </p>
      <p className="text-[13px] font-semibold">
        {score.active} {plural(score.active, "активний", "активні", "активних")}
      </p>
    </div>
  );
}

function RankingSheet({ data, onClose }: { data: HousesData; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Рейтинг сезону"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[78dvh] w-full max-w-[430px] flex-col gap-4 overflow-y-auto rounded-t-[32px] bg-background px-[18px] pb-10 pt-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-extrabold tracking-tight">Рейтинг сезону</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-2xl bg-surface px-4 text-sm font-bold"
          >
            Закрити
          </button>
        </div>

        {data.recent.length > 0 && (
          <section className="flex flex-col gap-2 rounded-3xl bg-surface p-4">
            <h3 className="text-xs font-extrabold tracking-[0.1em]">ЩО ЗМІНИЛО РАХУНОК</h3>
            {data.recent.map((e, i) => (
              <p key={i} className="flex items-center justify-between gap-3 text-sm">
                <span>{e.text}</span>
                <span className="flex shrink-0 items-center gap-1.5 font-extrabold">
                  <HouseMark house={e.house} size={11} />+{num(e.amount)}
                </span>
              </p>
            ))}
          </section>
        )}

        {data.top.length === 0 ? (
          <p className="text-sm text-muted-foreground">Поки ніхто не набрав балів. Будь першим.</p>
        ) : (
          <ol className="flex flex-col gap-1.5">
            {data.top.map((row, i) => {
              const me = data.me?.rank === i + 1;
              return (
                <li
                  key={row.id}
                  className={`flex items-center gap-3 rounded-2xl px-3.5 py-3 text-[15px] ${me ? "bg-ink text-white" : "bg-surface"}`}
                >
                  <span className="w-6 font-extrabold">{i + 1}</span>
                  <HouseMark house={row.house} size={12} color={me ? "#fff" : "var(--color-ink)"} />
                  <span className="grow font-semibold">
                    {row.name}
                    {me ? " — це ти" : ""}
                  </span>
                  <span className="font-extrabold">{num(row.karma)}</span>
                </li>
              );
            })}
          </ol>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          У рахунок Дому йде обмежена кількість балів від однієї людини за тиждень — щоб вирішувала
          команда, а не один герой. Твоя Карма при цьому росте без обмежень.
        </p>
      </div>
    </div>
  );
}
