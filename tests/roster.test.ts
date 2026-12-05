import { describe, expect, test } from "bun:test";

import { diffTotals, totalsFromLedger } from "../src/lib/audit";
import { DEFAULT_CONFIG } from "../src/lib/karma-config";
import { planAward, planReversal, type MemberState, type SeasonState } from "../src/lib/karma";
import {
  balanceHouses,
  makeFamilyCode,
  makeInviteCode,
  parseCsv,
  parseRoster,
  translit,
} from "../src/lib/roster";

const seq = (values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};

describe("roster", () => {
  test("reads Excel-style CSV with semicolons, quotes and BOM", () => {
    expect(parseCsv('﻿name;house\r\n"Марк; К.";spikes\r\n\r\n')).toEqual([
      ["name", "house"],
      ["Марк; К.", "spikes"],
    ]);
  });

  test("parses rows with Ukrainian headers and fills the default program", () => {
    const r = parseRoster(
      "Ім'я,Дім,Згода,Родина\nМарк К.,Spikes,так,f1\nСоля,кола,ні,\n",
      "cro-2026-1",
    );
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      {
        name: "Марк К.",
        house: "spikes",
        programs: ["cro-2026-1"],
        consent: true,
        family: "f1",
        line: 2,
      },
      {
        name: "Соля",
        house: "circles",
        programs: ["cro-2026-1"],
        consent: false,
        family: null,
        line: 3,
      },
    ]);
  });

  test("reports bad Houses, duplicates and likely surnames", () => {
    const r = parseRoster(
      "name,house,consent\nАня,red,так\nАня,,так\nАня,,так\nМарк Коваленко,,так\n,,\n",
    );
    expect(r.errors.some((e) => e.includes("невідомий Дім"))).toBe(true);
    expect(r.errors.some((e) => e.includes("двічі"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("прізвище"))).toBe(true);
  });

  test("missing consent closes the entry and warns", () => {
    const r = parseRoster("name\nТимур\n");
    expect(r.rows[0]!.consent).toBe(false);
    expect(r.warnings).toHaveLength(1);
  });

  test("family codes are sayable and unique", () => {
    expect(translit("Злата К.")).toBe("ZLATA");
    expect(translit("Єва")).toBe("YEVA");
    const taken = new Set(["MARK10"]);
    expect(makeFamilyCode("Марк", taken, seq([0, 0.5]))).toBe("MARK55");
    expect(makeFamilyCode("!!!", new Set(), seq([0.2]))).toBe("POINT28");
  });

  test("invite codes avoid look-alike characters", () => {
    const code = makeInviteCode(seq([0, 0.999, 0.5, 0.25, 0.75, 0.1, 0.9, 0.33]));
    expect(code).toHaveLength(8);
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]+$/);
  });

  test("members without a House level the Houses out", () => {
    const rows = [{ house: "spikes" as const }, { house: null }, { house: null }, { house: null }];
    const out = balanceHouses(rows, { circles: 0, spikes: 1 });
    expect(out.filter((r) => r.house === "circles")).toHaveLength(3);
    const out2 = balanceHouses([{ house: null }, { house: null }], { circles: 5, spikes: 5 });
    expect(out2.map((r) => r.house).sort()).toEqual(["circles", "spikes"]);
  });
});

describe("audit", () => {
  const opts = { timezone: DEFAULT_CONFIG.timezone, statuses: DEFAULT_CONFIG.statuses };
  const at = Date.UTC(2027, 0, 12, 10);

  test("ledger totals match the state the scoring core produced", () => {
    let member: MemberState = {
      id: "m1",
      name: "Марк",
      house: "spikes",
      karma: 0,
      seasonId: null,
      seasonKarma: 0,
      capKey: null,
      capUsed: 0,
      weekKey: null,
      weekKarma: 0,
      missions: 0,
    };
    let season: SeasonState = {
      id: "s1",
      type: "online",
      title: "S",
      cap: { period: "week", amount: 300 },
      score: { circles: { sum: 0, active: 0 }, spikes: { sum: 0, active: 0 } },
      recent: [],
    };
    const entries = [];
    const steps = [
      { memberId: "m1", amount: 1000, kind: "program" as const },
      { memberId: "m1", amount: 250, kind: "mission" as const },
      { memberId: "m1", amount: 100, kind: "bonus" as const },
      { house: "circles" as const, amount: 150, kind: "bonus" as const },
      { memberId: "m1", amount: 500, kind: "referral" as const },
    ];
    for (const s of steps) {
      const plan = planAward(
        s.memberId ? member : null,
        season,
        { ...s, reason: "t", by: 1, at },
        opts,
      );
      entries.push(plan.entry);
      if (plan.member) member = plan.member;
      if (plan.season) season = plan.season;
    }
    const undo = planReversal("e2", entries[1]!, member, season, 1, at + 1000, opts.timezone);
    entries.push(undo.entry);
    member = undo.member!;
    season = undo.season!;

    const totals = totalsFromLedger(entries);
    expect(totals.karma.m1).toBe(1600);
    // 250 fits the weekly cap of 300, the next 100 only adds 50; undoing the 250 leaves 50.
    expect(totals.score.s1!.spikes.sum).toBe(50);
    const stored = {
      members: [
        {
          id: "m1",
          karma: member.karma,
          seasonId: member.seasonId,
          seasonKarma: member.seasonKarma,
        },
      ],
      seasons: [{ id: "s1", score: season.score }],
    };
    expect(diffTotals(totals, stored)).toEqual([]);

    stored.members[0]!.karma += 5;
    stored.seasons[0]!.score.circles.sum -= 1;
    expect(diffTotals(totals, stored)).toHaveLength(2);
  });
});
