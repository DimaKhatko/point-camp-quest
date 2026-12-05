// Team roles. The first owner is bootstrapped from ADMIN_TELEGRAM_ID; everyone
// else lives in the `staff` collection and can be added or removed at runtime.
import "@tanstack/react-start/server-only";

import { staff } from "./store";
import type { Role } from "../lib/app-entry";

export async function getRole(telegramId: number): Promise<Role | null> {
  if (process.env.ADMIN_TELEGRAM_ID && String(telegramId) === process.env.ADMIN_TELEGRAM_ID) {
    return "owner";
  }
  const snap = await staff().doc(String(telegramId)).get();
  if (!snap.exists) return null;
  const d = snap.data() as { role?: unknown; active?: unknown };
  if (d.active === false) return null;
  return d.role === "owner" ? "owner" : d.role === "staff" ? "staff" : null;
}
