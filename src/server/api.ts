// Server functions behind the screens. Every one takes the session token issued
// by `enterApp`; identity and role are re-checked on the server for each call.
//
// This file is imported by the client for its RPC stubs, so server-only modules
// are pulled in with dynamic imports inside the handlers.
import { createServerFn } from "@tanstack/react-start";

import type { AwardReceipt, HomeData, HousesData, RosterMember } from "../lib/api-types";
import type { AdminAction, AppEntryResult, House, PendingUser } from "../lib/app-entry";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function tokenOf(data: unknown): { token: string } {
  if (!isRecord(data) || typeof data.token !== "string") throw new Error("token is required");
  return { token: data.token };
}
function isHouseValue(value: unknown): value is House {
  return value === "circles" || value === "spikes";
}
function badRequest(reason: string): Response {
  return new Response(JSON.stringify({ error: "Bad request", reason }), {
    status: 400,
    headers: { "content-type": "application/json" },
  });
}

/** "Я" screen. */
export const getHome = createServerFn({ method: "POST" })
  .validator(tokenOf)
  .handler(async ({ data }): Promise<HomeData> => {
    const { requireMember } = await import("./session");
    const actor = await requireMember(data.token);
    const { getHomeData } = await import("./views");
    return getHomeData(actor);
  });

/** "Доми" screen. Polled while open, so it stays at two document reads. */
export const getHouses = createServerFn({ method: "POST" })
  .validator(tokenOf)
  .handler(async ({ data }): Promise<HousesData> => {
    const { requireActor } = await import("./session");
    const actor = await requireActor(data.token);
    if (actor.status !== "active" && !actor.role) {
      throw new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
    }
    const { getHousesData } = await import("./views");
    return getHousesData(actor);
  });

/** Team: everyone who can be awarded, plus the quick amounts. */
export const staffRoster = createServerFn({ method: "POST" })
  .validator(tokenOf)
  .handler(async ({ data }): Promise<{ members: RosterMember[]; amounts: number[] }> => {
    const { requireStaff } = await import("./session");
    await requireStaff(data.token);
    const [{ listRoster }, { getAppMeta }] = await Promise.all([
      import("./members"),
      import("./config"),
    ]);
    const [members, meta] = await Promise.all([listRoster(), getAppMeta()]);
    return { members, amounts: meta.config.staffAmounts };
  });

interface StaffAwardInput {
  token: string;
  memberId?: string;
  house?: House;
  amount: number;
  reason: string;
  /** Client-generated id of this tap; a repeat with the same id is ignored. */
  key: string;
}

/** Team: give points to a House or to one participant. */
export const staffAward = createServerFn({ method: "POST" })
  .validator((data: unknown): StaffAwardInput => {
    if (!isRecord(data)) throw new Error("invalid payload");
    const { token, memberId, house, amount, reason, key } = data;
    if (typeof token !== "string") throw new Error("token is required");
    if (typeof key !== "string" || key.length < 8 || key.length > 64)
      throw new Error("key is required");
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0 || amount > 500) {
      throw new Error("amount must be an integer between 1 and 500");
    }
    const hasMember = typeof memberId === "string" && memberId.length > 0;
    if (hasMember === isHouseValue(house)) throw new Error("give exactly one of memberId or house");
    return {
      token,
      memberId: hasMember ? (memberId as string) : undefined,
      house: isHouseValue(house) ? house : undefined,
      amount,
      reason: typeof reason === "string" ? reason.trim().slice(0, 120) : "",
      key,
    };
  })
  .handler(async ({ data }): Promise<AwardReceipt> => {
    const { requireStaff } = await import("./session");
    const actor = await requireStaff(data.token);
    const [{ award }, { KarmaError }] = await Promise.all([
      import("./award"),
      import("../lib/karma"),
    ]);
    try {
      const out = await award({
        memberId: data.memberId,
        house: data.house,
        amount: data.amount,
        kind: "camp",
        reason: data.reason || "Бали від команди",
        by: actor.telegramId,
        key: `staff:${actor.telegramId}:${data.key}`,
      });
      return {
        entryId: out.entryId,
        duplicate: out.duplicate,
        label: out.memberName ?? (data.house === "circles" ? "Circles" : "Spikes"),
        amount: data.amount,
        toHouse: out.entry.toHouse,
        statusUp: out.statusUp,
      };
    } catch (err) {
      if (err instanceof KarmaError) throw badRequest(err.code);
      throw err;
    }
  });

/** Team: cancel an award (own, within 24h; the owner — any). */
export const staffUndo = createServerFn({ method: "POST" })
  .validator((data: unknown): { token: string; entryId: string } => {
    if (!isRecord(data) || typeof data.token !== "string" || typeof data.entryId !== "string") {
      throw new Error("token and entryId are required");
    }
    return { token: data.token, entryId: data.entryId };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const { requireStaff } = await import("./session");
    const actor = await requireStaff(data.token);
    const { reverseEntry } = await import("./award");
    await reverseEntry(data.entryId, actor);
    return { ok: true };
  });

/** Team: people who opened the app without a card and wait to be let in. */
export const staffQueue = createServerFn({ method: "POST" })
  .validator(tokenOf)
  .handler(async ({ data }): Promise<PendingUser[]> => {
    const { requireStaff } = await import("./session");
    await requireStaff(data.token);
    const { listPendingUsers } = await import("./users");
    return listPendingUsers();
  });

interface ResolveInput {
  token: string;
  telegramId: number;
  action: AdminAction;
  house?: House;
  memberId?: string;
}

/** Team: decide on a pending user. */
export const staffResolve = createServerFn({ method: "POST" })
  .validator((data: unknown): ResolveInput => {
    if (!isRecord(data)) throw new Error("invalid payload");
    const { token, telegramId, action, house, memberId } = data;
    if (typeof token !== "string") throw new Error("token is required");
    if (typeof telegramId !== "number" || !Number.isSafeInteger(telegramId)) {
      throw new Error("telegramId must be a number");
    }
    if (
      action !== "confirm_house" &&
      action !== "admit_newcomer" &&
      action !== "reject" &&
      action !== "bind_member"
    ) {
      throw new Error("invalid action");
    }
    if (action === "confirm_house" && !isHouseValue(house)) throw new Error("house is required");
    if (action === "bind_member" && typeof memberId !== "string")
      throw new Error("memberId is required");
    return {
      token,
      telegramId,
      action,
      house: isHouseValue(house) ? house : undefined,
      memberId: typeof memberId === "string" ? memberId : undefined,
    };
  })
  .handler(async ({ data }): Promise<AppEntryResult> => {
    const { requireStaff } = await import("./session");
    const actor = await requireStaff(data.token);
    const store = await import("./users");
    switch (data.action) {
      case "confirm_house":
        return store.confirmHouse(data.telegramId, data.house!);
      case "admit_newcomer":
        return store.admitNewcomer(data.telegramId);
      case "reject":
        return store.rejectUser(data.telegramId);
      case "bind_member": {
        const { bindUserToMember } = await import("./members");
        return bindUserToMember(data.telegramId, data.memberId!, actor.telegramId);
      }
    }
  });
