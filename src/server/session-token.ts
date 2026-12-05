// Signed session tokens. Telegram's initData goes stale an hour after the Mini
// App opens, so verifying it on every call would lock out anyone who keeps the
// app open. Instead `enterApp` verifies initData once and hands back this
// token; later calls prove identity with it.
//
// The token carries identity only. Roles and status are looked up in Firestore
// on every call, so removing someone from the team takes effect immediately.
//
// No "server-only" marker here on purpose: this file is pure and is imported by
// tests. It must still never be imported from client code (it needs the secret).
import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_TTL_SECONDS = 24 * 60 * 60;

export interface SessionPayload {
  /** Telegram user id. */
  tid: number;
  /** Expiry, epoch seconds. */
  exp: number;
}

export type SessionFailure = "malformed" | "bad_signature" | "expired";

function sign(body: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(body).digest();
}

export function createSessionToken(tid: number, secret: string, nowSeconds: number): string {
  const payload: SessionPayload = { tid, exp: nowSeconds + SESSION_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body, secret).toString("base64url")}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
  nowSeconds: number,
): { ok: true; payload: SessionPayload } | { ok: false; failure: SessionFailure } {
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return { ok: false, failure: "malformed" };
  const body = token.slice(0, dot);
  let given: Buffer;
  try {
    given = Buffer.from(token.slice(dot + 1), "base64url");
  } catch {
    return { ok: false, failure: "malformed" };
  }
  const expected = sign(body, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, failure: "bad_signature" };
  }
  let payload: SessionPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
  } catch {
    return { ok: false, failure: "malformed" };
  }
  if (!Number.isSafeInteger(payload.tid) || !Number.isSafeInteger(payload.exp)) {
    return { ok: false, failure: "malformed" };
  }
  if (payload.exp <= nowSeconds) return { ok: false, failure: "expired" };
  return { ok: true, payload };
}
