// SPDX-License-Identifier: MIT
/**
 * Backup and restore of the two things that cannot be recreated: the embedded database and `secrets.json`
 * (without the original keys, saved credentials in the database are unreadable). Restore is staged on disk and
 * applied at the next start, before the database opens.
 */
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { appDataDir, pgDataDir, secretsPath } from "./paths";
import { getLocalDb } from "./db-adapter";

interface Bundle { format: "superman-backup"; version: 1; createdAt: string; secrets: string; db: string }
const pendingPath = () => join(appDataDir(), "restore-pending.json");

export async function createBackup(): Promise<string> {
  const pg = await getLocalDb();
  const dump = await pg.dumpDataDir("gzip");
  const bundle: Bundle = { format: "superman-backup", version: 1, createdAt: new Date().toISOString(), secrets: readFileSync(secretsPath()).toString("base64"), db: Buffer.from(await dump.arrayBuffer()).toString("base64") };
  return JSON.stringify(bundle);
}

/** Validate and stage a backup; it replaces the current data at the next start. */
export function stageRestore(raw: string): void {
  let bundle: Bundle;
  try { bundle = JSON.parse(raw); } catch { throw new Error("This is not a SuperMan backup file."); }
  if (bundle?.format !== "superman-backup" || bundle.version !== 1 || typeof bundle.secrets !== "string" || typeof bundle.db !== "string") throw new Error("This is not a SuperMan backup file.");
  const secrets = JSON.parse(Buffer.from(bundle.secrets, "base64").toString("utf8"));
  for (const key of ["APP_DB_SECRET", "SESSION_SECRET", "APP_ENCRYPTION_KEY", "CRON_SECRET"]) if (typeof secrets[key] !== "string") throw new Error("The backup's secrets are incomplete.");
  writeFileSync(pendingPath(), raw, { mode: 0o600 });
}

/** Called before the database opens. Old data is kept next to the new, never deleted. */
export async function applyPendingRestore(): Promise<boolean> {
  const file = pendingPath();
  if (!existsSync(file)) return false;
  const bundle = JSON.parse(readFileSync(file, "utf8")) as Bundle;
  const stamp = Date.now();
  const data = pgDataDir();
  if (existsSync(data)) renameSync(data, `${data}.before-restore-${stamp}`);
  if (existsSync(secretsPath())) renameSync(secretsPath(), `${secretsPath()}.before-restore-${stamp}`);
  writeFileSync(secretsPath(), Buffer.from(bundle.secrets, "base64"), { mode: 0o600 });
  const pg = new PGlite(data, { loadDataDir: new Blob([Buffer.from(bundle.db, "base64")]) });
  await pg.waitReady;
  await pg.close();
  rmSync(file);
  return true;
}
