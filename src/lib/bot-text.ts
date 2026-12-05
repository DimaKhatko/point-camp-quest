// Everything the bot says, in one place. Participants are addressed as «ти»,
// calmly and without pressure. These are drafts for the owner's approval.
import type { CodeProblem, House } from "./app-entry";

const HOUSE: Record<House, string> = { circles: "Circles", spikes: "Spikes" };

const WEEKDAYS = ["неділі", "понеділка", "вівторка", "середи", "четверга", "п'ятниці", "суботи"];

/** "неділі, 20:00" in the given time zone. */
export function deadlineText(at: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    parts.find((p) => p.type === "weekday")?.value ?? "Sun",
  );
  const hh = parts.find((p) => p.type === "hour")?.value ?? "20";
  const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${WEEKDAYS[wd]}, ${hh}:${mm}`;
}

export const T = {
  openApp: "Відкрити гру",
  submitMission: "Здати місію",

  welcome: (name: string, house: House | null) =>
    house
      ? `${name}, ти в Домі ${HOUSE[house]}. У грі — твоя Карма, рахунок Домів і місія тижня.`
      : `${name}, ти в грі. Тут твоя Карма і місія тижня.`,
  alreadyIn: "Ти вже в грі.",
  needCard:
    "Щоб увійти в гру, відскануй QR зі своєї картки Дому. Якщо картки немає — напиши вожатим, вони додадуть тебе.",
  codeProblem: (p: CodeProblem) =>
    p === "code_used"
      ? "Цю картку вже використали з іншого акаунта. Напиши вожатим — зроблять нову."
      : p === "not_allowed"
        ? "Вхід за цією карткою закритий. Нехай батьки напишуть нам — розберемося."
        : "Такого коду немає. Перевір картку або напиши вожатим.",

  missionAsk: (title: string, until: string) =>
    `Місія «${title}». Надішли сюди фото, відео, голосове або текст — одним повідомленням. Приймаємо до ${until}.`,
  noMission: "Зараз відкритої місії немає. Нова з'явиться в каналі.",
  workReceived: "Прийнято. Вожаті подивляться, і бали з'являться в грі.",
  workReplaced: "Замінили твою роботу на нову. Вожаті подивляться, і бали з'являться в грі.",
  alreadyAccepted: "Цю місію тобі вже зараховано.",
  notReady: "Прийом робіт ще налаштовується. Спробуй трохи пізніше.",
  approved: (title: string, amount: number) => `Місію «${title}» зараховано: +${amount} Карми.`,
  best: (title: string, amount: number) =>
    `Твоя робота — серед найкращих у місії «${title}»: +${amount} Карми.`,
  statusUp: (status: string) => `У тебе новий статус: ${status}.`,
  retry: (title: string) =>
    `Місія «${title}»: вожаті просять спробувати ще раз. Надішли нову роботу сюди.`,

  // ---- team ----
  staffOnly: "Лише для команди",
  reviewCard: (name: string, house: House | null, title: string) =>
    `${name}${house ? ` · ${HOUSE[house]}` : ""}\nМісія: ${title}`,
  btnOk: (amount: number) => `Зарахувати +${amount}`,
  btnBest: (amount: number) => `Найкраща +${amount}`,
  btnRetry: "Ще раз",
  reviewed: (verdict: "ok" | "best" | "retry", amount: number, by: string) =>
    verdict === "retry" ? `Попросили спробувати ще раз — ${by}` : `Зараховано +${amount} — ${by}`,
  alreadyReviewed: "Цю роботу вже розглянули",

  missionHelp:
    "Нова місія: /mission Назва | Опис | 7\nОстання частина — скільки днів місія відкрита (типово 7). Закривається о 20:00.",
  missionNoSeason: "Сезон не відкрито — спершу його відкриває власник.",
  missionCreated: (title: string, until: string, link: string, posted: boolean) =>
    `Місію «${title}» відкрито до ${until}.\n${posted ? "Оголошення вже в каналі." : `Посилання для каналу: ${link}`}`,
  missionPost: (title: string, description: string, until: string, reward: number) =>
    `Місія тижня: ${title}\n\n${description ? `${description}\n\n` : ""}Приймаємо до ${until}. За виконану місію — +${reward} Карми тобі й бали твоєму Дому.`,
  missionsClosed: (n: number) => (n > 0 ? `Закрито місій: ${n}.` : "Відкритих місій немає."),
  score: (title: string, circles: number, spikes: number) =>
    `${title}\nCircles ${circles} — Spikes ${spikes}`,
  noSeason: "Сезон зараз не відкрито.",
  ids: (chatId: number, userId: number) => `chat id: ${chatId}\nваш Telegram ID: ${userId}`,
  staffHelp:
    "/mission Назва | Опис | 7 — відкрити місію\n/close — закрити відкриті місії\n/score — рахунок Домів\n/id — id цього чату",
};
