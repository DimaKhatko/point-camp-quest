import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { HOUSE_BG, HOUSE_NAME, Mascot, Scribble, type Mood } from "../components/karma/Mascot";
import type { HomeData } from "../lib/api-types";
import { deadline, num, plural } from "../lib/format";
import { useHome } from "../lib/queries";
import { haptic, shareText } from "../lib/telegram";
import { useTelegramAuth } from "../lib/telegram-auth";

const BOT_USERNAME = import.meta.env.VITE_BOT_USERNAME ?? "PointCampSagaBot";

export const Route = createFileRoute("/")({
  component: MePage,
});

function MePage() {
  const { entry, role, demo } = useTelegramAuth();
  const home = useHome();

  // A team member who isn't a participant has no profile of their own.
  if (!demo && !entry?.memberId && role) return <TeamOnly />;

  if (home.isPending)
    return <p className="px-6 pt-10 text-sm text-muted-foreground">Завантажуємо…</p>;
  if (home.isError || !home.data) {
    return (
      <div className="flex flex-col gap-3 px-6 pt-10">
        <p className="text-[15px] font-semibold">Не вдалося завантажити дані.</p>
        <button
          type="button"
          onClick={() => home.refetch()}
          className="self-start rounded-2xl bg-surface px-5 py-3 text-sm font-bold"
        >
          Спробувати ще раз
        </button>
      </div>
    );
  }
  return <Me data={home.data} />;
}

function TeamOnly() {
  return (
    <div className="flex flex-col gap-4 px-6 pt-12">
      <h1 className="text-[26px] font-extrabold tracking-tight">Ти в команді</h1>
      <p className="text-[15px] leading-relaxed text-muted-foreground">
        Нараховуй бали й підтверджуй вхід на екрані команди. Рахунок Домів — на вкладці «Доми».
      </p>
      <Link
        to="/team"
        className="tactile flex min-h-14 items-center justify-center rounded-[20px] bg-action text-[17px] font-extrabold text-white"
      >
        Відкрити екран команди
      </Link>
    </div>
  );
}

/** What the mascot says and how it looks, from the House's standing. */
function mascotLine(lead: number | null): { text: string; mood: Mood } {
  if (lead === null) return { text: "Радий тебе бачити!", mood: "happy" };
  if (lead > 0) return { text: `Ми попереду на ${num(lead)}!`, mood: "happy" };
  if (lead < 0) return { text: `Наздоженемо! Ще ${num(-lead)}`, mood: "determined" };
  return { text: "Порівну. Твій хід!", mood: "calm" };
}

function Me({ data }: { data: HomeData }) {
  const line = mascotLine(data.lead);
  const toNext = data.status.nextMin !== null ? data.status.nextMin - data.karma : null;
  const heroBg = data.house ? HOUSE_BG[data.house] : "bg-surface";

  return (
    <div className="flex flex-col gap-3.5 px-[18px] pt-[18px]">
      <header className="flex items-center justify-between">
        <h1 className="text-[22px] font-extrabold tracking-tight">{data.name}</h1>
        <span className="rounded-[14px] bg-ink px-3 py-1.5 text-xs font-bold text-white">
          {data.status.name}
        </span>
      </header>

      <section
        className={`relative h-[252px] overflow-hidden rounded-[36px] px-[22px] py-5 ${heroBg}`}
      >
        <p className="text-[13px] font-extrabold tracking-[0.12em]">КАРМА</p>
        <p className="font-display text-[62px] font-black leading-none">{num(data.karma)}</p>
        <div className="absolute left-[22px] top-[112px] flex -rotate-3 flex-col">
          <span className="font-hand text-2xl">
            {toNext !== null ? `ще ${num(toNext)} до статусу` : "ти на вершині!"}
          </span>
          <Scribble width={150} />
        </div>
        {data.house && (
          <>
            <p className="absolute bottom-[22px] left-[22px] max-w-[150px] rounded-[18px] rounded-bl-[4px] bg-white px-3.5 py-2.5 text-[15px] font-bold leading-tight">
              {line.text}
            </p>
            <Mascot
              house={data.house}
              mood={line.mood}
              level={data.status.index}
              size={132}
              className="mascot-bob absolute bottom-2.5 right-3.5"
            />
          </>
        )}
      </section>

      <MissionCard mission={data.mission} />

      <section className="grid grid-cols-3 gap-2.5">
        <Tile className={heroBg} value={`+${num(data.weekKarma)}`} label="за тиждень" />
        <Tile
          className="bg-surface"
          value={data.rank ? String(data.rank) : "—"}
          label="місце в сезоні"
        />
        <Tile
          className="bg-ink text-white"
          valueClassName={data.house === "circles" ? "text-circles" : "text-spikes"}
          value={String(data.missions)}
          label={`${plural(data.missions, "місія", "місії", "місій")} зроблено`}
        />
      </section>

      {data.referral && <InviteCard referral={data.referral} house={data.house} />}
    </div>
  );
}

function Tile({
  value,
  label,
  className,
  valueClassName = "",
}: {
  value: string;
  label: string;
  className: string;
  valueClassName?: string;
}) {
  return (
    <div className={`flex flex-col gap-0.5 rounded-[22px] px-3 py-3.5 ${className}`}>
      <span className={`font-display text-xl font-black ${valueClassName}`}>{value}</span>
      <span className="text-xs font-semibold">{label}</span>
    </div>
  );
}

function MissionCard({ mission }: { mission: HomeData["mission"] }) {
  if (!mission) {
    return (
      <section className="flex flex-col gap-1.5 rounded-[30px] bg-surface p-[18px]">
        <p className="text-xs font-bold text-action">Місія тижня</p>
        <p className="text-[17px] font-extrabold leading-snug tracking-tight">
          Нова місія з'явиться в каналі
        </p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Щотижня — одне завдання для тебе й твого Дому. Виконуй і приноси бали своїм.
        </p>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-3 rounded-[30px] bg-surface p-[18px]">
      <div className="flex flex-col gap-1">
        <p className="text-xs font-bold text-action">Місія тижня</p>
        <p className="text-[22px] font-extrabold leading-tight tracking-tight">{mission.title}</p>
      </div>
      {mission.done ? (
        <p className="rounded-[20px] bg-muted px-4 py-3.5 text-center text-[15px] font-bold">
          Роботу надіслано. Чекаємо на вожатих
        </p>
      ) : (
        <a
          href={`https://t.me/${BOT_USERNAME}?start=m_${mission.id}`}
          onClick={() => haptic("tap")}
          className="tactile mb-1.5 flex min-h-[58px] items-center justify-center rounded-[20px] bg-action text-[17px] font-extrabold text-white"
        >
          Здати місію · +{mission.reward}
        </a>
      )}
      <p className="font-hand -rotate-1 text-[21px]">{deadline(mission.closesAt)}</p>
    </section>
  );
}

/**
 * Two ways to pass the family code on, one tap each:
 * - to a friend ("show this to your parents"),
 * - to your own parents (a message they can forward to other parents).
 * The link carries the code, so nobody has to type it.
 */
function InviteCard({
  referral,
  house,
}: {
  referral: NonNullable<HomeData["referral"]>;
  house: HomeData["house"];
}) {
  const [sent, setSent] = useState<string | null>(null);
  const where = house ? ` у ${HOUSE_NAME[house]}` : "";

  const share = async (to: "friend" | "parents") => {
    haptic("tap");
    const text =
      to === "friend"
        ? `Привіт! Я їжджу в PointCamp і хочу, щоб наступного разу ми поїхали разом${where}. Покажи це батькам: з кодом ${referral.code} знижка ${referral.discountText} і вам, і нам.`
        : `Наш код у PointCamp — ${referral.code}. Якщо друзі питатимуть про табір, перешліть їм це повідомлення: з кодом знижка ${referral.discountText} і їм, і нам.`;
    const how = await shareText(text, referral.url);
    setSent(how === "copied" ? "Текст скопійовано" : null);
  };

  return (
    <section className="flex flex-col gap-3 rounded-[30px] bg-surface p-[18px]">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[17px] font-extrabold tracking-tight">Поклич друга{where}</p>
        <p className="text-[19px] font-extrabold tracking-[0.06em]">{referral.code}</p>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Друг їде з твоїм кодом — знижка {referral.discountText} обом родинам, а тобі й Дому Карма.
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => share("friend")}
          className="min-h-[50px] rounded-[18px] bg-ink text-[15px] font-bold text-white"
        >
          Надіслати другу
        </button>
        <button
          type="button"
          onClick={() => share("parents")}
          className="min-h-[50px] rounded-[18px] bg-muted text-[15px] font-bold"
        >
          Надіслати батькам
        </button>
      </div>
      {sent && <p className="text-xs font-semibold text-ok">{sent}</p>}
    </section>
  );
}
