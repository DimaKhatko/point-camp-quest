// Shared helpers for the owner scripts (`bun run karma <command>`).
// Scripts run on the owner's computer with the same .env as the server and
// talk to Firestore directly — there is no admin UI to secure or maintain.
import { mergeConfig, type KarmaConfig } from "../src/lib/karma-config";

export interface Args {
  _: string[];
  flags: Record<string, string | true>;
}

/** `import roster.csv --program cro-2027-1 --apply` → positionals and flags. */
export function parseArgs(argv: string[]): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    if (eq > 0) out.flags[a.slice(2, eq)] = a.slice(eq + 1);
    else if (argv[i + 1] !== undefined && !argv[i + 1]!.startsWith("--"))
      out.flags[a.slice(2)] = argv[++i]!;
    else out.flags[a.slice(2)] = true;
  }
  return out;
}

export function opt(args: Args, name: string): string | undefined {
  const v = args.flags[name];
  return typeof v === "string" ? v : undefined;
}

export function die(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

/** Who the scripts act as in the ledger and the admin log. */
export function ownerId(): number {
  return Number(process.env.ADMIN_TELEGRAM_ID) || 0;
}

export const BOT = process.env.VITE_BOT_USERNAME || "PointCampSagaBot";

/** Database handles, loaded lazily so `--help` works without credentials. */
export async function open() {
  const [{ db }, store, firestore] = await Promise.all([
    import("../src/server/firebase-admin"),
    import("../src/server/store"),
    import("firebase-admin/firestore"),
  ]);
  const metaSnap = await store.appMeta().get();
  const meta = (metaSnap.data() ?? {}) as { currentSeasonId?: string | null; config?: unknown };
  const config: KarmaConfig = mergeConfig(meta.config);
  return {
    db,
    store,
    FieldValue: firestore.FieldValue,
    Timestamp: firestore.Timestamp,
    config,
    currentSeasonId: meta.currentSeasonId ?? null,
  };
}

export type Ctx = Awaited<ReturnType<typeof open>>;

/** Every write command previews by default and writes only with --apply. */
export function dryRunNote(args: Args): boolean {
  const apply = args.flags.apply === true;
  if (!apply) console.log("\nЦе перевірка: нічого не записано. Щоб записати, додайте --apply\n");
  return apply;
}

export function table(rows: (string | number)[][]): void {
  if (rows.length === 0) return;
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => String(r[i] ?? "").length)));
  for (const r of rows) console.log(r.map((c, i) => String(c ?? "").padEnd(widths[i]!)).join("  "));
}

export const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
