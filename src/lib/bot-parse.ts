// Turning a Telegram update into what the person meant. Pure, so the bot's
// behaviour can be tested without Telegram (see tests/bot.test.ts).
import { localDate } from "./karma";

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

interface TgFile {
  file_id: string;
}

export interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
  caption?: string;
  photo?: TgFile[];
  video?: TgFile;
  video_note?: TgFile;
  voice?: TgFile;
  audio?: TgFile;
  document?: TgFile;
  animation?: TgFile;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; data?: string; message?: TgMessage };
}

export type Verdict = "ok" | "best" | "retry";
export type WorkKind = "photo" | "video" | "voice" | "file" | "text";

export type Intent =
  | { type: "start"; payload: string | null }
  | { type: "command"; name: string; args: string }
  | { type: "work"; kind: WorkKind; fileId: string | null; text: string }
  | { type: "review"; verdict: Verdict; submissionId: string }
  | { type: "ignore" };

export function intentOf(update: TgUpdate): Intent {
  const cb = update.callback_query;
  if (cb) {
    const m = /^r:(ok|best|retry):([A-Za-z0-9_-]{3,60})$/.exec(cb.data ?? "");
    return m
      ? { type: "review", verdict: m[1] as Verdict, submissionId: m[2]! }
      : { type: "ignore" };
  }
  const msg = update.message;
  if (!msg || !msg.from) return { type: "ignore" };

  const text = (msg.text ?? "").trim();
  const cmd = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text);
  if (cmd) {
    const name = cmd[1]!.toLowerCase();
    const args = (cmd[2] ?? "").trim();
    if (name === "start") return { type: "start", payload: args || null };
    return { type: "command", name, args };
  }
  // Work is only accepted in a private chat; group chatter is ignored.
  if (msg.chat.type !== "private") return { type: "ignore" };

  const caption = (msg.caption ?? "").trim();
  if (msg.photo?.length) {
    return {
      type: "work",
      kind: "photo",
      fileId: msg.photo[msg.photo.length - 1]!.file_id,
      text: caption,
    };
  }
  const video = msg.video ?? msg.video_note ?? msg.animation;
  if (video) return { type: "work", kind: "video", fileId: video.file_id, text: caption };
  const voice = msg.voice ?? msg.audio;
  if (voice) return { type: "work", kind: "voice", fileId: voice.file_id, text: caption };
  if (msg.document)
    return { type: "work", kind: "file", fileId: msg.document.file_id, text: caption };
  if (text) return { type: "work", kind: "text", fileId: null, text };
  return { type: "ignore" };
}

export const reviewData = (verdict: Verdict, submissionId: string) =>
  `r:${verdict}:${submissionId}`;

/** UTC instant of a wall-clock hour in a time zone (handles DST). */
export function zonedHour(y: number, m: number, d: number, hour: number, timezone: string): number {
  const guess = Date.UTC(y, m - 1, d, hour);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return guess - (shown - guess);
}

export interface MissionDraft {
  title: string;
  description: string;
  closesAt: number;
}

/**
 * `/mission Назва | Опис | 7` — the last part is the number of days the mission
 * stays open (default 7). It closes at 20:00 local time on that day.
 */
export function parseMission(
  args: string,
  now: number,
  timezone: string,
): MissionDraft | { error: string } {
  const parts = args
    .split("|")
    .map((p) => p.trim())
    .filter((p, i) => p !== "" || i === 0);
  const title = parts[0] ?? "";
  if (title.length < 3) return { error: "title" };
  let days = 7;
  const last = parts[parts.length - 1]!;
  if (parts.length > 1 && /^\d{1,2}$/.test(last)) {
    days = Number(last);
    parts.pop();
  }
  if (days < 1 || days > 60) return { error: "days" };
  const { y, m, d } = localDate(now, timezone);
  return {
    title: title.slice(0, 80),
    description: parts.slice(1).join(" | ").slice(0, 1500),
    closesAt: zonedHour(y, m, d + days, 20, timezone),
  };
}
