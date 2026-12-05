// The free Firestore tier has no backups, so this is the backup: one JSON file
// with every collection. Keep the files off shared drives — they hold names.
import { mkdirSync, writeFileSync } from "node:fs";

import { open, type Args } from "./lib";

const COLLECTIONS = [
  "members",
  "users",
  "invites",
  "staff",
  "seasons",
  "boards",
  "ledger",
  "missions",
  "submissions",
  "referrals",
  "adminLog",
  "meta",
];

export default async function backup(_args: Args): Promise<void> {
  const { db } = await open();
  const dump: Record<string, Record<string, unknown>> = {};
  let docs = 0;
  for (const name of COLLECTIONS) {
    const snap = await db.collection(name).get();
    dump[name] = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
    docs += snap.size;
  }
  mkdirSync("backups", { recursive: true });
  const file = `backups/karma-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify(dump, null, 1));
  console.log(`✓ ${docs} документів → ${file}`);
}
