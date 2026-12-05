// Session handling for server functions: issue a token at entry, and turn a
// token back into a verified actor (identity + current status + role).
import "@tanstack/react-start/server-only";

import { createHash } from "node:crypto";

import { db } from "./firebase-admin";
import { getRole } from "./roles";
import { createSessionToken, verifySessionToken } from "./session-token";
import { isHouse } from "./houses";
import type { House, Role, UserStatus } from "../lib/app-entry";

const JSON_HEADERS = { "content-type": "application/json" };

function fail(status: number, error: string, reason?: string): Response {
  return new Response(JSON.stringify({ error, reason }), { status, headers: JSON_HEADERS });
}

/**
 * SESSION_SECRET if set; otherwise derived from the bot token so a deploy
 * without the new variable keeps working. Rotating the bot token then also
 * invalidates all sessions, which is the behaviour you want.
 */
function secret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) throw new Error("Missing SESSION_SECRET or TELEGRAM_BOT_TOKEN");
  return createHash("sha256").update(`point-karma-session:${botToken}`).digest("hex");
}

export function issueSession(telegramId: number): string {
  return createSessionToken(telegramId, secret(), Math.floor(Date.now() / 1000));
}

export interface Actor {
  telegramId: number;
  status: UserStatus;
  house: House | null;
  memberId: string | null;
  role: Role | null;
}

/** Verify a session token and load who it belongs to. Throws a 401 Response. */
export async function requireActor(token: unknown): Promise<Actor> {
  if (typeof token !== "string" || token.length === 0)
    throw fail(401, "Unauthorized", "no_session");
  const result = verifySessionToken(token, secret(), Math.floor(Date.now() / 1000));
  if (!result.ok) throw fail(401, "Unauthorized", result.failure);

  const telegramId = result.payload.tid;
  const [userSnap, role] = await Promise.all([
    db.collection("users").doc(String(telegramId)).get(),
    getRole(telegramId),
  ]);
  if (!userSnap.exists) throw fail(401, "Unauthorized", "unknown_user");
  const u = userSnap.data() as { status?: UserStatus; house?: unknown; memberId?: unknown };
  return {
    telegramId,
    status: u.status ?? "pending",
    house: isHouse(u.house) ? u.house : null,
    memberId: typeof u.memberId === "string" ? u.memberId : null,
    role,
  };
}

/** An active participant with a game profile. */
export async function requireMember(token: unknown): Promise<Actor & { memberId: string }> {
  const actor = await requireActor(token);
  if (actor.status !== "active" || !actor.memberId) throw fail(403, "Forbidden", "not_active");
  return actor as Actor & { memberId: string };
}

/** Team member (staff or owner). */
export async function requireStaff(token: unknown): Promise<Actor & { role: Role }> {
  const actor = await requireActor(token);
  if (!actor.role) throw fail(403, "Forbidden", "not_staff");
  return actor as Actor & { role: Role };
}
