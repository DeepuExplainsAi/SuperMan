// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * Migration fallback for the OpenMan -> SuperMan rename. This is the ONLY module that may name the old product.
 *  - `applyLegacyEnv`: `OPENMAN_*` is read as a fallback for `SUPERMAN_*` (one release).
 *  - `migrateLegacyData`: when an old data/workspace dir exists and the new one does not, COPY it (never delete).
 * Pure node (no `@/` imports) so Electron's main process can use it too.
 */
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const OLD = "OpenMan";
const OLD_ENV = "OPENMAN_";

export function applyLegacyEnv(env: NodeJS.ProcessEnv = process.env): void {
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith(OLD_ENV) || value === undefined) continue;
    const next = `SUPERMAN_${key.slice(OLD_ENV.length)}`;
    if (env[next] === undefined) env[next] = value;
  }
}

export interface MigrationPlan {
  from: string;
  to: string;
}

/** Old -> new directory pairs for this OS. `userData` is the new app data dir (Electron `userData` or `appDataDir()`). */
export function legacyPlans(userData: string, platform: NodeJS.Platform = process.platform, home = homedir(), env: NodeJS.ProcessEnv = process.env): MigrationPlan[] {
  const plans: MigrationPlan[] = [{ from: join(dirname(userData), OLD), to: userData }];
  if (platform === "linux") {
    const share = env.XDG_DATA_HOME || join(home, ".local", "share");
    plans.push({ from: join(share, OLD.toLowerCase()), to: join(share, "superman") });
  }
  const profile = platform === "win32" ? env.USERPROFILE || home : home;
  plans.push({ from: join(profile, `${OLD}Workspace`), to: join(profile, "SuperManWorkspace") });
  plans.push({ from: join(home, `.${OLD.toLowerCase()}`), to: join(home, ".superman") });
  return plans;
}

/** Copy each old dir that exists to its new location when that does not exist yet. Returns the copies made. */
export function migrateLegacyData(plans: MigrationPlan[]): MigrationPlan[] {
  const done: MigrationPlan[] = [];
  for (const p of plans) {
    if (p.from === p.to || !existsSync(p.from) || existsSync(p.to)) continue;
    try {
      mkdirSync(dirname(p.to), { recursive: true });
      cpSync(p.from, p.to, { recursive: true, errorOnExist: true, force: false });
      done.push(p);
    } catch {
      /* a partial copy never removes the original; the user keeps the old data */
    }
  }
  return done;
}
