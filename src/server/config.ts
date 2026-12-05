// App-wide settings stored in `meta/app`: the current season and any overrides
// of the default game config. Cached briefly so screens don't re-read it.
import "@tanstack/react-start/server-only";

import { appMeta } from "./store";
import { mergeConfig, type KarmaConfig } from "../lib/karma-config";

export interface AppMeta {
  currentSeasonId: string | null;
  config: KarmaConfig;
}

const TTL_MS = 30_000;
let cached: { at: number; value: AppMeta } | null = null;

export async function getAppMeta(): Promise<AppMeta> {
  const now = Date.now();
  if (cached && now - cached.at < TTL_MS) return cached.value;
  const snap = await appMeta().get();
  const data = (snap.data() ?? {}) as { currentSeasonId?: unknown; config?: unknown };
  const value: AppMeta = {
    currentSeasonId: typeof data.currentSeasonId === "string" ? data.currentSeasonId : null,
    config: mergeConfig(data.config),
  };
  cached = { at: now, value };
  return value;
}
