/**
 * One-release compatibility with the pre-rename product (data folders and `OPENMAN_*` environment variables).
 * Nothing here deletes or modifies old data: the first start only COPIES it into the new locations.
 */
import { cpSync, existsSync, readdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Maps each `OPENMAN_X` variable to `SUPERMAN_X` unless the new name is already set. */
export function applyLegacyEnv(env: NodeJS.ProcessEnv = process.env): void {
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("OPENMAN_") && value !== undefined && env[`SUPERMAN_${key.slice(8)}`] === undefined) env[`SUPERMAN_${key.slice(8)}`] = value;
  }
}

type Os = "windows" | "macos" | "linux";
const osOf = (p: NodeJS.Platform): Os => (p === "win32" ? "windows" : p === "darwin" ? "macos" : "linux");

/** Where the old app kept data: Electron's `userData` (package name `openman`) or the backend's own default (`OpenMan`). */
export function legacyAppDataDirs(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const names = ["openman", "OpenMan"];
  switch (osOf(platform)) {
    case "windows": return names.map((n) => join(env.APPDATA || join(home, "AppData", "Roaming"), n));
    case "macos": return names.map((n) => join(home, "Library", "Application Support", n));
    default: return [join(env.XDG_CONFIG_HOME || join(home, ".config"), "openman"), join(env.XDG_DATA_HOME || join(home, ".local", "share"), "openman")];
  }
}

export function legacyWorkspaceDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(osOf(platform) === "windows" ? env.USERPROFILE || home : home, "OpenManWorkspace");
}

/** Site data folders were `.openman`; in the copy they become `.superman`. */
function renameSiteFolders(workspace: string): void {
  const sites = join(workspace, "sites");
  if (!existsSync(sites)) return;
  for (const site of readdirSync(sites)) {
    const old = join(sites, site, ".openman");
    if (existsSync(old) && !existsSync(join(sites, site, ".superman"))) renameSync(old, join(sites, site, ".superman"));
  }
}

function copyOver(from: string, to: string): void {
  cpSync(from, to, { recursive: true, force: false, errorOnExist: false });
}

export interface MigrationResult { appData: string | null; workspace: string | null }

/**
 * Copies the old app data and workspace into the new locations when the new app data holds no `secrets.json` yet.
 * Pass `appData`/`workspace` as null to skip one (for example when the user set an explicit override).
 */
export function migrateLegacyData(opts: { appData: string | null; workspace: string | null; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; home?: string }): MigrationResult {
  const { platform = process.platform, env = process.env, home = homedir() } = opts;
  const result: MigrationResult = { appData: null, workspace: null };
  const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory();
  if (opts.appData && !existsSync(join(opts.appData, "secrets.json"))) {
    const from = legacyAppDataDirs(platform, env, home).find((d) => d !== opts.appData && existsSync(join(d, "secrets.json")));
    if (from) { copyOver(from, opts.appData); result.appData = from; }
  }
  if (opts.workspace && result.appData) {
    const from = legacyWorkspaceDir(platform, env, home);
    if (from !== opts.workspace && isDir(from) && !isDir(join(opts.workspace, "uploads"))) {
      copyOver(from, opts.workspace);
      renameSiteFolders(opts.workspace);
      result.workspace = from;
    }
  }
  return result;
}
