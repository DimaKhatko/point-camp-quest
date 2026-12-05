import { describe, expect, test } from "bun:test";

import { intentOf, parseMission, reviewData, zonedHour, type TgUpdate } from "../src/lib/bot-parse";
import { deadlineText } from "../src/lib/bot-text";

const from = { id: 7, first_name: "Марк" };
const priv = { id: 7, type: "private" };
const msg = (extra: object, chat = priv): TgUpdate => ({
  update_id: 1,
  message: { message_id: 10, chat, from, ...extra },
});

describe("bot intents", () => {
  test("/start with and without a payload", () => {
    expect(intentOf(msg({ text: "/start c_K7QM3XPD" }))).toEqual({
      type: "start",
      payload: "c_K7QM3XPD",
    });
    expect(intentOf(msg({ text: "/start" }))).toEqual({ type: "start", payload: null });
  });

  test("commands may be addressed to the bot in a group", () => {
    expect(
      intentOf(
        msg(
          { text: "/mission@PointCampSagaBot Форма | опис | 5" },
          { id: -100, type: "supergroup" },
        ),
      ),
    ).toEqual({
      type: "command",
      name: "mission",
      args: "Форма | опис | 5",
    });
  });

  test("work: the largest photo, video notes, plain text", () => {
    expect(
      intentOf(msg({ photo: [{ file_id: "s" }, { file_id: "L" }], caption: " ось " })),
    ).toEqual({
      type: "work",
      kind: "photo",
      fileId: "L",
      text: "ось",
    });
    expect(intentOf(msg({ video_note: { file_id: "v" } }))).toMatchObject({
      kind: "video",
      fileId: "v",
    });
    expect(intentOf(msg({ text: "Мій Дім — це…" }))).toEqual({
      type: "work",
      kind: "text",
      fileId: null,
      text: "Мій Дім — це…",
    });
  });

  test("group chatter and unknown buttons are ignored", () => {
    expect(intentOf(msg({ text: "привіт" }, { id: -100, type: "supergroup" }))).toEqual({
      type: "ignore",
    });
    expect(intentOf({ update_id: 2, callback_query: { id: "1", from, data: "x" } })).toEqual({
      type: "ignore",
    });
  });

  test("review buttons round-trip and fit Telegram's 64 bytes", () => {
    const id = `${"a".repeat(20)}_${"b".repeat(20)}`;
    const data = reviewData("best", id);
    expect(data.length).toBeLessThanOrEqual(64);
    expect(intentOf({ update_id: 3, callback_query: { id: "1", from, data } })).toEqual({
      type: "review",
      verdict: "best",
      submissionId: id,
    });
  });
});

describe("missions", () => {
  const tz = "Europe/Kyiv";
  // Tuesday 12 January 2027, 10:00 UTC = 12:00 in Kyiv (winter, UTC+2).
  const now = Date.UTC(2027, 0, 12, 10);

  test("closes at 20:00 Kyiv time after the given number of days", () => {
    const m = parseMission("Форма твого Дому | Знайди коло або трикутник | 5", now, tz);
    expect(m).toEqual({
      title: "Форма твого Дому",
      description: "Знайди коло або трикутник",
      closesAt: Date.UTC(2027, 0, 17, 18),
    });
    expect(deadlineText((m as { closesAt: number }).closesAt, tz)).toBe("неділі, 20:00");
  });

  test("defaults to a week; a description may contain bars", () => {
    const m = parseMission("Назва | а | б", now, tz) as { description: string; closesAt: number };
    expect(m.description).toBe("а | б");
    expect(m.closesAt).toBe(Date.UTC(2027, 0, 19, 18));
  });

  test("rejects an empty title and silly durations", () => {
    expect(parseMission("", now, tz)).toEqual({ error: "title" });
    expect(parseMission("Назва | 0", now, tz)).toEqual({ error: "days" });
  });

  test("summer time is handled", () => {
    expect(zonedHour(2027, 7, 1, 20, tz)).toBe(Date.UTC(2027, 6, 1, 17));
  });
});
