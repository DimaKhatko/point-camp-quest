import { describe, expect, test } from "bun:test";

import { DEFAULT_CONFIG } from "../src/lib/karma-config";
import {
  KarmaError,
  planAward,
  planReversal,
  statusFor,
  weekKey,
  dayKey,
  type MemberState,
  type SeasonState,
} from "../src/lib/karma";

const opts = { timezone: DEFAULT_CONFIG.timezone, statuses: DEFAULT_CONFIG.statuses };
const T0 = Date.UTC(2027, 1, 24, 10, 0); // Wed 24 Feb 2027, 12:00 Kyiv

function member(over: Partial<MemberState> = {}): MemberState {
  return {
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
    ...over,
  };
}
function season(over: Partial<SeasonState> = {}): SeasonState {
  return {
    id: "s1",
    type: "online",
    title: "Сезон",
    cap: { period: "week", amount: 300 },
    score: { circles: { sum: 0, active: 0 }, spikes: { sum: 0, active: 0 } },
    recent: [],
    ...over,
  };
}
const give = (amount: number, extra = {}) => ({
  memberId: "m1",
  amount,
  kind: "camp" as const,
  reason: "тест",
  by: 1,
  at: T0,
  ...extra,
});

describe("time keys", () => {
  test("day and ISO week are computed in Kyiv time", () => {
    // 22:30 UTC on Sunday is already Monday in Kyiv.
    const lateSunday = Date.UTC(2027, 1, 28, 22, 30);
    expect(dayKey(lateSunday, "Europe/Kyiv")).toBe("2027-03-01");
    expect(weekKey(lateSunday, "Europe/Kyiv")).toBe("2027-W09");
    expect(weekKey(T0, "Europe/Kyiv")).toBe("2027-W08");
  });
  test("ISO week at year boundary", () => {
    expect(weekKey(Date.UTC(2027, 0, 1, 12), "Europe/Kyiv")).toBe("2026-W53");
    expect(weekKey(Date.UTC(2027, 0, 4, 12), "Europe/Kyiv")).toBe("2027-W01");
  });
});

describe("planAward", () => {
  test("House award raises the House score and nobody's Karma (scenario 4)", () => {
    const plan = planAward(
      null,
      season(),
      { house: "circles", amount: 50, kind: "camp", reason: "квест", by: 1, at: T0 },
      opts,
    );
    expect(plan.member).toBeNull();
    expect(plan.entry.amount).toBe(0);
    expect(plan.entry.toHouse).toBe(50);
    expect(plan.season!.score.circles.sum).toBe(50);
    expect(plan.season!.score.spikes.sum).toBe(0);
    expect(plan.season!.recent[0]!.text).toBe("квест");
  });

  test("member award: Karma, season Karma and House score grow together", () => {
    const plan = planAward(member(), season(), give(50), opts);
    expect(plan.member!.karma).toBe(50);
    expect(plan.member!.seasonKarma).toBe(50);
    expect(plan.entry.toHouse).toBe(50);
    expect(plan.season!.score.spikes).toEqual({ sum: 50, active: 1 });
  });

  test("past the cap Karma keeps growing, the House score stops (scenario 5)", () => {
    let m = member();
    let s = season();
    for (const amount of [100, 100, 100, 100]) {
      const plan = planAward(m, s, give(amount), opts);
      m = plan.member!;
      s = plan.season!;
    }
    expect(m.karma).toBe(400);
    expect(m.seasonKarma).toBe(400);
    expect(m.capUsed).toBe(300);
    expect(s.score.spikes.sum).toBe(300);
    expect(s.score.spikes.active).toBe(1);
  });

  test("the cap resets in a new period", () => {
    const m = member({
      seasonId: "s1",
      seasonKarma: 300,
      karma: 300,
      capKey: "2027-W08",
      capUsed: 300,
    });
    const nextWeek = T0 + 7 * 86_400_000;
    const plan = planAward(
      m,
      season({ score: { circles: { sum: 0, active: 0 }, spikes: { sum: 300, active: 1 } } }),
      give(50, { at: nextWeek }),
      opts,
    );
    expect(plan.entry.toHouse).toBe(50);
    expect(plan.member!.capUsed).toBe(50);
    expect(plan.season!.score.spikes.active).toBe(1);
  });

  test("a partial amount fits under the cap", () => {
    const m = member({
      seasonId: "s1",
      seasonKarma: 280,
      karma: 280,
      capKey: "2027-W08",
      capUsed: 280,
    });
    const plan = planAward(m, season(), give(50), opts);
    expect(plan.entry.toHouse).toBe(20);
    expect(plan.entry.capDelta).toBe(20);
    expect(plan.member!.karma).toBe(330);
  });

  test("program Karma is lifetime only", () => {
    const plan = planAward(member(), season(), give(1000, { kind: "program" }), opts);
    expect(plan.member!.karma).toBe(1000);
    expect(plan.member!.seasonKarma).toBe(0);
    expect(plan.season).toBeNull();
    expect(plan.entry.seasonId).toBeNull();
    expect(plan.statusUp?.name).toBe("Пойнтер");
  });

  test("referral Karma does not count for the House through the member", () => {
    const plan = planAward(member(), season(), give(500, { kind: "referral" }), opts);
    expect(plan.member!.karma).toBe(500);
    expect(plan.entry.toHouse).toBe(0);
    expect(plan.season!.score.spikes).toEqual({ sum: 0, active: 1 });
  });

  test("bypassCap counts in full and leaves the cap untouched", () => {
    const m = member({
      seasonId: "s1",
      seasonKarma: 300,
      karma: 300,
      capKey: "2027-W08",
      capUsed: 300,
    });
    const plan = planAward(m, season(), give(100, { kind: "bonus", bypassCap: true }), opts);
    expect(plan.entry.toHouse).toBe(100);
    expect(plan.member!.capUsed).toBe(300);
  });

  test("a new season starts the member's season counters from zero", () => {
    const m = member({
      karma: 900,
      seasonId: "old",
      seasonKarma: 700,
      capKey: "2027-W08",
      capUsed: 300,
    });
    const plan = planAward(m, season({ id: "new" }), give(50), opts);
    expect(plan.member!.seasonId).toBe("new");
    expect(plan.member!.seasonKarma).toBe(50);
    expect(plan.entry.toHouse).toBe(50);
    expect(plan.member!.karma).toBe(950);
  });

  test("without a season only lifetime Karma grows", () => {
    const plan = planAward(member(), null, give(50), opts);
    expect(plan.member!.karma).toBe(50);
    expect(plan.season).toBeNull();
    expect(plan.entry.toHouse).toBe(0);
  });

  test("a member without a House earns Karma but scores for nobody", () => {
    const plan = planAward(member({ house: null }), season(), give(50), opts);
    expect(plan.member!.karma).toBe(50);
    expect(plan.season).toBeNull();
  });

  test("mission counter and week Karma", () => {
    const plan = planAward(member(), season(), give(50, { kind: "mission" }), opts);
    expect(plan.member!.missions).toBe(1);
    expect(plan.member!.weekKarma).toBe(50);
  });

  test("rejects bad input", () => {
    expect(() => planAward(member(), season(), give(0), opts)).toThrow(KarmaError);
    expect(() => planAward(member(), season(), give(-5), opts)).toThrow(KarmaError);
    expect(() => planAward(member(), season(), give(1.5), opts)).toThrow(KarmaError);
    expect(() => planAward(null, season(), give(10), opts)).toThrow(KarmaError);
    expect(() =>
      planAward(
        null,
        null,
        { house: "circles", amount: 10, kind: "camp", reason: "x", by: 1, at: T0 },
        opts,
      ),
    ).toThrow(KarmaError);
    expect(() => planAward(member(), season(), { ...give(10), house: "circles" }, opts)).toThrow(
      KarmaError,
    );
  });
});

describe("planReversal", () => {
  test("undo restores member, cap and House exactly (scenario 7)", () => {
    const first = planAward(member(), season(), give(100, { kind: "mission" }), opts);
    const second = planAward(first.member!, first.season!, give(250), opts);
    expect(second.entry.toHouse).toBe(200);

    const undo = planReversal(
      "e2",
      second.entry,
      second.member!,
      second.season!,
      1,
      T0 + 1000,
      opts.timezone,
    );
    expect(undo.entry.amount).toBe(-250);
    expect(undo.entry.toHouse).toBe(-200);
    expect(undo.member).toEqual(first.member);
    expect(undo.season!.score).toEqual(first.season!.score);
  });

  test("undoing the only award makes the member idle again", () => {
    const plan = planAward(member(), season(), give(50), opts);
    const undo = planReversal("e1", plan.entry, plan.member!, plan.season!, 1, T0, opts.timezone);
    expect(undo.season!.score.spikes).toEqual({ sum: 0, active: 0 });
    expect(undo.member!.karma).toBe(0);
  });

  test("House award undo", () => {
    const plan = planAward(
      null,
      season(),
      { house: "circles", amount: 100, kind: "camp", reason: "гра", by: 1, at: T0 },
      opts,
    );
    const undo = planReversal("e1", plan.entry, null, plan.season!, 1, T0, opts.timezone);
    expect(undo.season!.score.circles.sum).toBe(0);
  });

  test("an entry from a closed season only changes lifetime Karma", () => {
    const plan = planAward(member(), season({ id: "old" }), give(50), opts);
    const later = { ...plan.member!, seasonId: "new", seasonKarma: 10 };
    const undo = planReversal("e1", plan.entry, later, season({ id: "new" }), 1, T0, opts.timezone);
    expect(undo.member!.karma).toBe(0);
    expect(undo.member!.seasonKarma).toBe(10);
    expect(undo.season).toBeNull();
  });

  test("a reversal cannot be reversed", () => {
    const plan = planAward(member(), season(), give(50), opts);
    const undo = planReversal("e1", plan.entry, plan.member!, plan.season!, 1, T0, opts.timezone);
    expect(() =>
      planReversal("r1", undo.entry, undo.member!, undo.season!, 1, T0, opts.timezone),
    ).toThrow(KarmaError);
  });
});

describe("statusFor", () => {
  test("thresholds and progress", () => {
    const s = statusFor(1240, DEFAULT_CONFIG.statuses);
    expect(s.current.name).toBe("Пойнтер");
    expect(s.next!.min).toBe(2000);
    expect(s.progress).toBeCloseTo(0.24, 2);
    expect(statusFor(0, DEFAULT_CONFIG.statuses).index).toBe(0);
    expect(statusFor(99999, DEFAULT_CONFIG.statuses).next).toBeNull();
  });
});

describe("ledger invariant", () => {
  test("Karma and House score always equal the sum of ledger entries", () => {
    let m = member();
    let s = season();
    const ledger = [];
    const steps = [
      give(100),
      give(250, { kind: "mission" }),
      give(500, { kind: "referral" }),
      give(1000, { kind: "program" }),
      give(40, { at: T0 + 8 * 86_400_000 }),
    ];
    for (const step of steps) {
      const plan = planAward(m, s, step, opts);
      ledger.push(plan.entry);
      m = plan.member!;
      s = plan.season ?? s;
    }
    const undo = planReversal("x", ledger[1]!, m, s, 1, T0, opts.timezone);
    ledger.push(undo.entry);
    m = undo.member!;
    s = undo.season ?? s;
    expect(m.karma).toBe(ledger.reduce((a, e) => a + e.amount, 0));
    expect(s.score.spikes.sum).toBe(ledger.reduce((a, e) => a + e.toHouse, 0));
  });
});
