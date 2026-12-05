import { expect, test } from "bun:test";

import {
  SESSION_TTL_SECONDS,
  createSessionToken,
  verifySessionToken,
} from "../src/server/session-token";

const NOW = 1_800_000_000;

test("a token verifies for 24 hours and not a second longer (scenario 11)", () => {
  const token = createSessionToken(42, "secret", NOW);
  const twoHoursLater = verifySessionToken(token, "secret", NOW + 2 * 3600);
  expect(twoHoursLater).toEqual({ ok: true, payload: { tid: 42, exp: NOW + SESSION_TTL_SECONDS } });
  expect(verifySessionToken(token, "secret", NOW + SESSION_TTL_SECONDS)).toEqual({
    ok: false,
    failure: "expired",
  });
});

test("a token signed with another secret is rejected", () => {
  const token = createSessionToken(42, "secret", NOW);
  expect(verifySessionToken(token, "other", NOW)).toEqual({ ok: false, failure: "bad_signature" });
});

test("a tampered payload is rejected", () => {
  const token = createSessionToken(42, "secret", NOW);
  const forged = Buffer.from(JSON.stringify({ tid: 1, exp: NOW + 999999 })).toString("base64url");
  expect(verifySessionToken(`${forged}.${token.split(".")[1]}`, "secret", NOW)).toEqual({
    ok: false,
    failure: "bad_signature",
  });
});

test("garbage is rejected", () => {
  for (const bad of ["", "abc", ".", "a.", ".b"]) {
    expect(verifySessionToken(bad, "secret", NOW).ok).toBe(false);
  }
});
