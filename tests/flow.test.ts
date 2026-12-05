/* eslint-disable @typescript-eslint/no-explicit-any -- test reads loosely-typed documents */
// The whole season in one test, against an in-memory database: roster import,
// entry by House card, points from the team, a weekly mission through the bot,
// a referral, program Karma, closing the season — and the ledger audit at the
// end. Telegram is replaced by a recorder.
import { beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { FakeFirestore } from "./fake-firestore";
import { diffTotals, totalsFromLedger } from "../src/lib/audit";
import { reviewData, type TgUpdate } from "../src/lib/bot-parse";
import type { LedgerEntry } from "../src/lib/karma";

const db = new FakeFirestore();
const sent: { method: string; payload: Record<string, unknown> }[] = [];
const root = resolve(import.meta.dir, "..");

mock.module(join(root, "src/server/firebase-admin.ts"), () => ({ db, adminApp: {} }));
mock.module(join(root, "src/server/telegram-api.ts"), () => ({
  BOT_USERNAME: "TestBot",
  webhookSecret: () => "secret",
  tg: async (method: string, payload: Record<string, unknown>) => {
    sent.push({ method, payload });
    return { message_id: sent.length };
  },
}));

const OWNER = 1;
const COUNSELLOR = 2;
const MARK = 100;
const TEAM_CHAT = -500;
const args = (list: string[], flags: Record<string, string | true> = {}) => ({
  _: list,
  flags: { apply: true as const, ...flags },
});
const docs = (col: string) => db.list(col).map(([id, d]) => ({ id, ...d }) as Record<string, any>);
const said = (chatId: number) =>
  sent
    .filter((s) => s.method === "sendMessage" && s.payload.chat_id === chatId)
    .map((s) => String(s.payload.text));
const privateMsg = (from: number, extra: object): TgUpdate => ({
  update_id: 1,
  message: {
    message_id: 50,
    chat: { id: from, type: "private" },
    from: { id: from, first_name: "Марк" },
    ...extra,
  },
});
const teamMsg = (from: number, text: string): TgUpdate => ({
  update_id: 1,
  message: {
    message_id: 60,
    chat: { id: TEAM_CHAT, type: "supergroup" },
    from: { id: from, first_name: "Оля" },
    text,
  },
});

let bot: typeof import("../src/server/bot");
let awardMod: typeof import("../src/server/award");

beforeAll(async () => {
  process.env.ADMIN_TELEGRAM_ID = String(OWNER);
  process.env.STAFF_CHAT_ID = String(TEAM_CHAT);
  delete process.env.CHANNEL_ID;
  console.log = () => {};

  const dir = mkdtempSync(join(tmpdir(), "karma-"));
  const csv = join(dir, "roster.csv");
  writeFileSync(
    csv,
    "name,house,consent,family\nМарк К.,spikes,так,f1\nЗлата К.,,так,f1\nСоля,circles,так,\nТимур,,ні,\n",
  );
  await (await import("../scripts/cmd-import")).default(args([csv], { program: "cro-2026-1" }));
  await (
    await import("../scripts/cmd-staff")
  ).default(args(["add", String(COUNSELLOR)], { name: "Оля" }));
  await (
    await import("../scripts/cmd-season")
  ).default(
    args(["open", "online-2027"], {
      type: "online",
      title: "Сезон 2027",
      from: "2027-01-10",
      to: "2027-06-01",
    }),
  );
  bot = await import("../src/server/bot");
  awardMod = await import("../src/server/award");
});

describe("a season, end to end", () => {
  test("import: Houses are levelled, siblings share a family code, everyone gets a card", () => {
    const members = docs("members");
    expect(members).toHaveLength(4);
    expect(members.filter((m) => m.house === "circles")).toHaveLength(2);
    const mark = members.find((m) => m.name === "Марк К.")!;
    const zlata = members.find((m) => m.name === "Злата К.")!;
    expect(mark.familyCode).toMatch(/^MARK\d\d$/);
    expect(zlata.familyCode).toBe(mark.familyCode);
    expect(mark.programs).toEqual(["cro-2026-1"]);
    expect(docs("invites")).toHaveLength(4);
    expect(db.read("meta", "app")).toEqual({ currentSeasonId: "online-2027" });
  });

  test("a card lets its owner in, once; no consent means no entry", async () => {
    const mark = docs("members").find((m) => m.name === "Марк К.")!;
    const code = docs("invites").find((i) => i.memberId === mark.id)!.id;

    await bot.handleUpdate(privateMsg(MARK, { text: "/start" }), "https://app");
    expect(said(MARK).at(-1)).toContain("відскануй QR");

    await bot.handleUpdate(privateMsg(MARK, { text: `/start c_${code}` }), "https://app");
    expect(said(MARK).at(-1)).toContain("ти в Домі Spikes");
    expect(db.read("users", String(MARK))).toMatchObject({
      status: "active",
      house: "spikes",
      memberId: mark.id,
    });
    expect(db.read("members", mark.id)!.telegramId).toBe(MARK);

    await bot.handleUpdate(privateMsg(777, { text: `/start c_${code}` }), "https://app");
    expect(said(777).at(-1)).toContain("вже використали");

    const tymur = docs("members").find((m) => m.name === "Тимур")!;
    const closed = docs("invites").find((i) => i.memberId === tymur.id)!.id;
    await bot.handleUpdate(privateMsg(778, { text: `/start c_${closed}` }), "https://app");
    expect(said(778).at(-1)).toContain("закритий");
  });

  test("team points: the House gets no more than the weekly cap from one person", async () => {
    const mark = docs("members").find((m) => m.name === "Марк К.")!;
    for (let i = 0; i < 4; i++) {
      await awardMod.award({
        memberId: mark.id,
        amount: 100,
        kind: "bonus",
        reason: "Допоміг",
        by: COUNSELLOR,
        key: `t:${i}`,
      });
    }
    const again = await awardMod.award({
      memberId: mark.id,
      amount: 100,
      kind: "bonus",
      reason: "Допоміг",
      by: COUNSELLOR,
      key: "t:3",
    });
    expect(again.duplicate).toBe(true);
    expect(db.read("members", mark.id)).toMatchObject({
      karma: 400,
      seasonKarma: 400,
      capUsed: 300,
    });
    const season = db.read("seasons", "online-2027") as any;
    expect(season.score.spikes).toEqual({ sum: 300, active: 1 });
    expect((db.read("boards", "online-2027") as any).rows[mark.id]).toEqual({
      n: "Марк К.",
      h: "spikes",
      k: 400,
    });

    const undone = await awardMod.reverseEntry("t:0", { telegramId: COUNSELLOR, role: "staff" });
    expect(undone.duplicate).toBe(false);
    expect(db.read("members", mark.id)).toMatchObject({ karma: 300, capUsed: 200 });
  });

  test("mission: opened by the team, sent to the bot, reviewed with one tap", async () => {
    await bot.handleUpdate(teamMsg(MARK, "/mission Чужа місія"), "https://app");
    expect(docs("missions")).toHaveLength(0);

    await bot.handleUpdate(
      teamMsg(COUNSELLOR, "/mission Форма твого Дому | Знайди коло або трикутник | 5"),
      "https://app",
    );
    const mission = docs("missions")[0]!;
    expect(mission).toMatchObject({
      title: "Форма твого Дому",
      status: "open",
      seasonId: "online-2027",
      reward: 50,
    });
    expect(said(TEAM_CHAT).some((t) => t.includes(`start=m_${mission.id}`))).toBe(true);

    await bot.handleUpdate(
      privateMsg(MARK, { photo: [{ file_id: "small" }, { file_id: "big" }] }),
      "https://app",
    );
    expect(sent.some((s) => s.method === "copyMessage" && s.payload.chat_id === TEAM_CHAT)).toBe(
      true,
    );
    const mark = docs("members").find((m) => m.name === "Марк К.")!;
    const subId = `${mission.id}_${mark.id}`;
    expect(db.read("submissions", subId)).toMatchObject({
      status: "pending",
      fileId: "big",
      kind: "photo",
    });
    expect(said(MARK).at(-1)).toContain("Прийнято");

    const tap = (from: number, verdict: "ok" | "best" | "retry"): TgUpdate => ({
      update_id: 2,
      callback_query: {
        id: "cb",
        from: { id: from, first_name: "Оля" },
        data: reviewData(verdict, subId),
        message: { message_id: 61, chat: { id: TEAM_CHAT, type: "supergroup" } },
      },
    });
    await bot.handleUpdate(tap(MARK, "best"), "https://app");
    expect(db.read("submissions", subId)!.status).toBe("pending");

    await bot.handleUpdate(tap(COUNSELLOR, "ok"), "https://app");
    await bot.handleUpdate(tap(COUNSELLOR, "best"), "https://app");
    expect(db.read("submissions", subId)).toMatchObject({
      status: "approved",
      amount: 50,
      reviewedBy: COUNSELLOR,
    });
    expect(db.read("members", mark.id)).toMatchObject({ karma: 350, missions: 1 });
    expect(said(MARK).at(-1)).toContain("зараховано: +50");

    await bot.handleUpdate(privateMsg(MARK, { text: "ще одна спроба" }), "https://app");
    expect(said(MARK).at(-1)).toContain("вже зараховано");
  });

  test("referral: Karma for both siblings, House points for each House, only once per friend", async () => {
    const code = docs("members").find((m) => m.name === "Марк К.")!.familyCode;
    const referral = (await import("../scripts/cmd-referral")).default;
    await referral(args([code], { friend: "угода 1042" }));
    await referral(args([code], { friend: "угода 1042" }));
    const mark = docs("members").find((m) => m.name === "Марк К.")!;
    const zlata = docs("members").find((m) => m.name === "Злата К.")!;
    expect(mark.karma).toBe(850);
    expect(zlata.karma).toBe(500);
    const season = db.read("seasons", "online-2027") as any;
    expect(season.score.spikes.sum).toBe(200 + 50 + 300);
    expect(season.score.circles.sum).toBe(300);
    expect(docs("referrals")).toHaveLength(1);
  });

  test("program Karma is lifetime only and safe to run twice", async () => {
    const program = (await import("../scripts/cmd-program")).default;
    await program(args(["cro-2026-1"], { title: "Хорватія 2026" }));
    await program(args(["cro-2026-1"], { title: "Хорватія 2026" }));
    const mark = docs("members").find((m) => m.name === "Марк К.")!;
    expect(mark.karma).toBe(1850);
    expect(mark.seasonKarma).toBe(850);
    expect((db.read("seasons", "online-2027") as any).score.spikes.sum).toBe(550);
  });

  test("the stored totals equal the ledger, and the season closes with a winner", async () => {
    const totals = totalsFromLedger(docs("ledger") as unknown as LedgerEntry[]);
    const diffs = diffTotals(totals, {
      members: docs("members").map((m) => ({
        id: m.id,
        karma: m.karma,
        seasonId: m.seasonId,
        seasonKarma: m.seasonKarma,
      })),
      seasons: docs("seasons").map((s) => ({ id: s.id, score: s.score })),
    });
    expect(diffs).toEqual([]);

    await (await import("../scripts/cmd-season")).default(args(["close", "online-2027"]));
    expect(db.read("seasons", "online-2027")).toMatchObject({ status: "closed", winner: "spikes" });
    expect(db.read("meta", "app")).toEqual({ currentSeasonId: null });
  });
});
