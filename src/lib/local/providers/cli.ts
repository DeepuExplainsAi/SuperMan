// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * Subscription providers: run the user's own installed CLI (Claude Code, Codex, Gemini CLI, or a custom one) headless.
 *
 * - The CLI keeps its own login. We never read, copy or store its credentials (Gemini's login is detected by the
 *   existence of its credential file only).
 * - The child gets an allowlisted environment and the prompt on stdin, so no secret or prompt is in argv.
 * - The CLI uses ITS OWN tool permissions, not this app's approval gates. The default is the CLI's most restrictive mode.
 */
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { existsSync, statSync, mkdirSync, createWriteStream } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { appDataDir } from "../paths";
import { classifyFailure, newParseState, parseGenericLine, parseJsonLine, type Dialect, type Draft } from "./cli-parsers";

export type CliId = "claude-code" | "codex" | "antigravity" | "gemini-cli" | "custom-cli";
export const CLI_IDS: CliId[] = ["claude-code", "codex", "antigravity", "gemini-cli", "custom-cli"];
export type CliPermission = "safe" | "edits" | "full";
export type CliFormat = "text" | "json-lines" | "stream-json";
/** Antigravity CLI's own reasoning-effort values (verified from `agy --help`: low|medium|high|xhigh|max). */
export type CliEffort = "low" | "medium" | "high" | "xhigh" | "max";
export const CLI_EFFORTS: CliEffort[] = ["low", "medium", "high", "xhigh", "max"];
export interface CliConfig {
  /** Absolute path to the executable (optional for built-ins; required for custom). */
  command?: string;
  /** Custom CLI only: argument template; `{model}` is replaced. The prompt is always written to stdin. */
  args?: string[];
  format?: CliFormat;
  permission?: CliPermission;
  /** Antigravity CLI only: passed as `--effort`; the CLI rejects values outside its own list. */
  effort?: CliEffort;
  timeoutSec?: number;
}
export const isCliProvider = (p: string): p is CliId => (CLI_IDS as string[]).includes(p);

export interface CliNotice {
  text: string;
  url: string;
  /** The provider that replaces this one. */
  successor?: CliId;
}

interface CliDef {
  id: CliId;
  label: string;
  bin: string;
  pkg?: string;
  dialect?: Dialect;
  /** Official install command, shown as a hint. */
  installHint: string;
  /** Official download page, when the CLI is not an npm package. */
  downloadUrl?: string;
  versionArgs: string[];
  statusArgs?: string[];
  loginArgs: string[];
  modelsArgs?: string[];
  /** Output format override; defaults to stream-json (the streaming parsers). */
  format?: CliFormat;
  /**
   * The CLI only accepts its prompt as a flag value (Antigravity CLI: `-p=<prompt>`), never on stdin. The prompt is
   * then visible in this machine's process list for the length of the run; the UI says so next to the provider.
   */
  promptInArgv?: boolean;
  /** The CLI reports failures on stderr and still exits 0, so empty output plus stderr is an error. */
  failsOnStderr?: boolean;
  /** A provider-level warning shown in the UI (for example a retired sign-in). */
  notice?: CliNotice;
  run(model: string | undefined, permission: CliPermission, cfg?: CliConfig): string[];
}

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,120}$/;
const model = (m?: string) => (m && MODEL_RE.test(m) ? ["--model", m] : []);

export const CLI_DEFS: Record<Exclude<CliId, "custom-cli">, CliDef> = {
  "claude-code": {
    id: "claude-code", label: "Claude Code", bin: "claude", pkg: "@anthropic-ai/claude-code", dialect: "claude",
    installHint: "npm install -g @anthropic-ai/claude-code",
    versionArgs: ["--version"], statusArgs: ["auth", "status"], loginArgs: ["auth", "login"],
    run: (m, p) => ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--no-session-persistence",
      "--permission-mode", { safe: "plan", edits: "acceptEdits", full: "bypassPermissions" }[p], ...model(m)],
  },
  codex: {
    id: "codex", label: "OpenAI Codex", bin: "codex", pkg: "@openai/codex", dialect: "codex",
    installHint: "npm install -g @openai/codex",
    versionArgs: ["--version"], statusArgs: ["login", "status"], loginArgs: ["login"], modelsArgs: ["debug", "models"],
    run: (m, p) => ["exec", "--json", "--skip-git-repo-check", "--color", "never", "--ephemeral",
      "-s", { safe: "read-only", edits: "workspace-write", full: "danger-full-access" }[p], ...(m && MODEL_RE.test(m) ? ["-m", m] : []), "-"],
  },
  "gemini-cli": {
    id: "gemini-cli", label: "Gemini CLI", bin: "gemini", pkg: "@google/gemini-cli", dialect: "gemini",
    installHint: "npm install -g @google/gemini-cli",
    versionArgs: ["--version"], loginArgs: [], modelsArgs: ["--list-models"],
    notice: {
      text: "Google stopped serving Gemini CLI sign-ins for individual, Google AI Pro and Google AI Ultra accounts on 18 June 2026. An installed CLI still runs, but its own login is refused: move to Antigravity.",
      url: "https://antigravity.google/docs/gcli-migration",
      successor: "antigravity",
    },
    run: (m, p) => ["-p", "Follow the instructions given on stdin.", "-o", "stream-json", "--skip-trust",
      "--approval-mode", { safe: "plan", edits: "auto_edit", full: "yolo" }[p], ...model(m)],
  },
  // Google's replacement for Gemini CLI (the Antigravity family). Flags below are from `agy --help` (v1.5.20).
  antigravity: {
    id: "antigravity", label: "Antigravity CLI (Google)", bin: "agy", dialect: "gemini", format: "text",
    promptInArgv: true, failsOnStderr: true,
    installHint: "macOS/Linux: curl -fsSL antigravity.google/cli/install.sh | bash · Windows: irm antigravity.google/cli/install.ps1 | iex",
    downloadUrl: "https://antigravity.google/download",
    versionArgs: ["--version"], loginArgs: [], modelsArgs: ["models"],
    // Prompt last: the CLI warns when flags follow a prompt flag. `-p=<prompt>` is the form it asks for.
    run: (m, p, cfg) => [...model(m), "--mode", { safe: "plan", edits: "accept-edits", full: "auto" }[p],
      ...(cfg?.effort ? ["--effort", cfg.effort] : []), "--output-format", "text", "-p={prompt}"],
  },
};

/* ------------------------------------------------------------------ binary discovery */

const isWin = process.platform === "win32";
export function cliInstallDir(): string { return join(appDataDir(), "cli"); }
function privateBin(): string { return join(cliInstallDir(), "node_modules", ".bin"); }
function extraDirs(): string[] {
  const h = homedir();
  return isWin
    ? [join(process.env.APPDATA ?? join(h, "AppData", "Roaming"), "npm"), join(h, ".local", "bin")]
    : [join(h, ".local", "bin"), join(h, ".npm-global", "bin"), join(h, ".claude", "local"), "/usr/local/bin", "/opt/homebrew/bin", "/usr/bin"];
}
export function findOnPath(name: string, dirs: string[] = [privateBin(), ...(process.env.PATH ?? "").split(delimiter), ...extraDirs()]): string | null {
  const exts = isWin ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").toLowerCase().split(";").filter((e) => [".exe", ".cmd", ".bat"].includes(e)) : [""];
  for (const dir of dirs.filter(Boolean)) {
    for (const ext of exts) {
      const file = join(dir, name + ext);
      try { if (statSync(file).isFile()) return file; } catch { /* next */ }
    }
  }
  return null;
}
function resolveCommand(id: CliId, cfg?: CliConfig): string | null {
  if (cfg?.command) return existsSync(cfg.command) ? cfg.command : null;
  return id === "custom-cli" ? null : findOnPath(CLI_DEFS[id].bin);
}

/* ------------------------------------------------------------------ process helpers */

const ENV_ALLOW = /^(PATH|PATHEXT|HOME|USER|USERNAME|LOGNAME|SHELL|TERM|LANG|LANGUAGE|LC_[A-Z]+|TZ|TMPDIR|TEMP|TMP|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|PROGRAMW6432|HOMEDRIVE|HOMEPATH|COMPUTERNAME|XDG_[A-Z_]+|HTTPS?_PROXY|NO_PROXY|ALL_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|CLAUDE_CONFIG_DIR|CODEX_HOME|GEMINI_CLI_HOME|NO_COLOR|FORCE_COLOR)$/i;
/** Environment for a CLI child: an allowlist, so app secrets and unrelated tokens never reach it. */
export function scrubbedEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = {} as NodeJS.ProcessEnv;
  for (const [k, v] of Object.entries(base)) if (v !== undefined && ENV_ALLOW.test(k)) env[k] = v;
  env.NO_COLOR = "1"; env.CI = "1";
  return env;
}

/** Inside cmd.exe double quotes only `"` and `%` stay special; a trailing backslash would escape the closing quote. */
const SAFE_SHIM_ARG = /^[^"%\r\n\u0000]*[^"%\r\n\u0000\\]$|^$/;
/** Node refuses to spawn `.cmd`/`.bat` directly; route them through cmd.exe with validated, quoted arguments. */
export function launchSpec(file: string, args: string[]): { file: string; args: string[]; options: SpawnOptions } {
  if (isWin && /\.(cmd|bat)$/i.test(file)) {
    for (const a of [file, ...args]) if (!SAFE_SHIM_ARG.test(a)) throw new Error("Unsupported character in a command argument for a .cmd shim.");
    const line = [file, ...args].map((a) => `"${a}"`).join(" ");
    return { file: process.env.ComSpec || "cmd.exe", args: ["/d", "/s", "/c", `"${line}"`], options: { windowsVerbatimArguments: true } };
  }
  return { file, args, options: {} };
}

const live = new Set<ChildProcess>();
export function killTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return;
  if (isWin) spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill());
  else { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } }
}
export function killAllCli(): void { for (const c of live) killTree(c); }
process.once("exit", killAllCli);

function start(file: string, args: string[], cwd?: string, extraEnv?: Record<string, string>): ChildProcess {
  const spec = launchSpec(file, args);
  const child = spawn(spec.file, spec.args, { cwd, env: { ...scrubbedEnv(), ...extraEnv }, stdio: ["pipe", "pipe", "pipe"], detached: !isWin, windowsHide: true, ...spec.options });
  live.add(child);
  child.once("close", () => live.delete(child));
  child.on("error", () => live.delete(child));
  return child;
}

export async function capture(file: string, args: string[], opts: { timeoutMs?: number; cwd?: string; env?: Record<string, string> } = {}): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    let stdout = "", stderr = "", timedOut = false;
    let child: ChildProcess;
    try { child = start(file, args, opts.cwd, opts.env); } catch (e) { return resolve({ code: null, stdout: "", stderr: String(e), timedOut: false }); }
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, opts.timeoutMs ?? 20_000);
    child.stdout!.on("data", (d: Buffer) => { if (stdout.length < 4_000_000) stdout += d; });
    child.stderr!.on("data", (d: Buffer) => { if (stderr.length < 200_000) stderr += d; });
    child.stdin!.on("error", () => undefined); child.stdin!.end();
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: null, stdout, stderr: stderr + String(e), timedOut }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut }); });
  });
}

/* ------------------------------------------------------------------ detection */

export type CliState = "not-installed" | "not-logged-in" | "ready";
export interface CliStatus {
  id: CliId; label: string; state: CliState; path?: string; version?: string; installHint: string; canInstall: boolean;
  detail?: string; permissionNote: string; loginCommand?: string; notice?: CliNotice; downloadUrl?: string;
  /** Effort values the CLI itself accepts (`azy --help`); empty when it has no such flag. */
  efforts?: CliEffort[];
}
const PERMISSION_NOTE = "This CLI runs with its OWN tool permissions, not SuperMan approval gates. Default: the CLI's most restrictive mode (read-only/plan).";

function geminiHasLogin(): boolean {
  const dir = process.env.GEMINI_CLI_HOME ? join(process.env.GEMINI_CLI_HOME, ".gemini") : join(homedir(), ".gemini");
  return existsSync(join(dir, "oauth_creds.json")); // existence only; the file is never opened
}

/**
 * Antigravity has no `login status` subcommand and exits 0 even when signed out (verified against v1.5.20): the only
 * check it offers is `agy models`, which answers "Please sign in…" until the CLI has a login.
 */
async function antigravityLogin(path: string): Promise<{ loggedIn: boolean; detail?: string; models?: string[] }> {
  const r = await capture(path, ["models"], { timeoutMs: 30_000 });
  const text = `${r.stdout}\n${r.stderr}`;
  if (/sign ?in|authentication|log ?in/i.test(text) && !r.stdout.trim().startsWith("[")) {
    return { loggedIn: false, detail: "Run the CLI once (Login) and finish its browser sign-in; then press Re-check." };
  }
  if (r.code !== 0) return { loggedIn: false, detail: "The CLI answered, but `agy models` failed." };
  return { loggedIn: true, models: parseAntigravityModels(r.stdout) };
}

/** `agy models` output is parsed defensively: it is only read when the CLI is signed in, and unknown shapes yield []. */
function parseAntigravityModels(stdout: string): string[] {
  if (!stdout.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(stdout);
    const list = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === "object" ? (parsed as { models?: unknown }).models : undefined);
    if (Array.isArray(list)) return list.map((m) => (typeof m === "string" ? m : typeof (m as { id?: unknown })?.id === "string" ? String((m as { id: string }).id) : "")).filter(Boolean);
  } catch { /* not JSON: fall through to lines */ }
  const ids = new Set<string>();
  for (const line of stdout.split(/\r?\n/)) {
    const hit = /^\s*([A-Za-z0-9][\w.:/-]{1,80})(?:\s|$)/.exec(line);
    if (hit && !/^(fetching|error|available|models?)$/i.test(hit[1])) ids.add(hit[1]);
  }
  return [...ids];
}

export async function detectCli(id: CliId, cfg?: CliConfig): Promise<CliStatus> {
  const def = id === "custom-cli" ? null : CLI_DEFS[id];
  const base = { id, label: def?.label ?? "Custom CLI", installHint: def?.installHint ?? "Point to any executable that reads a prompt on stdin.", canInstall: Boolean(def?.pkg), permissionNote: PERMISSION_NOTE,
    ...(def?.notice ? { notice: def.notice } : {}), ...(def?.downloadUrl ? { downloadUrl: def.downloadUrl } : {}),
    ...(id === "antigravity" ? { efforts: CLI_EFFORTS } : {}) };
  const path = resolveCommand(id, cfg);
  if (!path) return { ...base, state: "not-installed" };
  if (!def) return { ...base, state: "ready", path, detail: "Login is managed by that program." };
  const v = await capture(path, def.versionArgs);
  if (v.code !== 0) return { ...base, state: "not-installed", path, detail: "Found, but `--version` failed." };
  const version = v.stdout.trim().split(/\r?\n/)[0]?.slice(0, 80);
  if (id === "antigravity") {
    const agy = await antigravityLogin(path);
    const loginCommand = [def.bin, ...def.loginArgs].join(" ").trim();
    return { ...base, state: agy.loggedIn ? "ready" : "not-logged-in", path, version, loginCommand,
      detail: agy.detail ?? (agy.models?.length ? "Login detected from `agy models`." : undefined) };
  }
  let loggedIn: boolean;
  if (def.statusArgs) loggedIn = (await capture(path, def.statusArgs)).code === 0;
  else loggedIn = geminiHasLogin();
  const loginCommand = [def.bin, ...def.loginArgs].join(" ");
  return { ...base, state: loggedIn ? "ready" : "not-logged-in", path, version, loginCommand,
    detail: def.statusArgs ? undefined : "Login detected from the CLI's own credential file (existence only); press Test to verify." };
}

/** The terminal line the Login button types: always a built-in command, never user text. */
export function loginLine(id: CliId): string | null {
  if (id === "custom-cli") return null;
  const def = CLI_DEFS[id];
  const path = findOnPath(def.bin);
  if (!path) return null;
  const q = isWin ? `& "${path}"` : `'${path.replace(/'/g, "'\\''")}'`;
  return `${q} ${def.loginArgs.join(" ")}`.trim();
}

/** Models the CLI itself reports (Codex catalog, Gemini list). Claude Code has no list command: aliases are used. */
export async function cliModels(id: CliId, cfg?: CliConfig): Promise<string[]> {
  if (id === "custom-cli") return [];
  const def = CLI_DEFS[id];
  const path = resolveCommand(id, cfg);
  // A missing binary is a reason, not an empty list: the UI shows it instead of pretending the provider has no models.
  if (!path) throw new Error(`${def.label} is not installed.`);
  if (!def.modelsArgs) return [];
  const r = await capture(path, def.modelsArgs, { timeoutMs: 30_000 });
  if (id === "antigravity") {
    const out = `${r.stdout}\n${r.stderr}`;
    if (/sign ?in|authentication required/i.test(out)) throw new Error("Sign in to the Antigravity CLI first: press Login and finish its browser sign-in.");
    return parseAntigravityModels(r.stdout);
  }
  if (r.code !== 0) throw new Error(r.stderr.trim().slice(0, 300) || "The CLI could not list models.");
  if (id === "codex") {
    const j = JSON.parse(r.stdout) as { models?: { slug?: string; visibility?: string }[] };
    return (j.models ?? []).filter((m) => m.slug && m.visibility !== "hide").map((m) => m.slug!);
  }
  return [...r.stdout.matchAll(/^([A-Za-z0-9][\w.-]*) \(/gm)].map((m) => m[1]);
}

/* ------------------------------------------------------------------ install (explicit user action) */

export interface InstallJob { state: "running" | "done" | "failed"; log: string[]; }
const jobs = ((globalThis as { __smInstall?: Map<string, InstallJob> }).__smInstall ??= new Map());
export const installJob = (id: CliId): InstallJob | undefined => jobs.get(id);

async function ensureNpm(log: (s: string) => void): Promise<{ file: string; args: string[]; env?: Record<string, string> }> {
  const sys = findOnPath("npm", (process.env.PATH ?? "").split(delimiter).concat(extraDirs()));
  if (sys) return { file: sys, args: [] };
  const root = join(cliInstallDir(), "_npm");
  const cli = join(root, "package", "bin", "npm-cli.js");
  if (!existsSync(cli)) {
    log("npm not found; downloading npm from registry.npmjs.org…");
    mkdirSync(root, { recursive: true });
    const meta = await (await fetch("https://registry.npmjs.org/npm/latest", { signal: AbortSignal.timeout(30_000) })).json() as { dist?: { tarball?: string; integrity?: string } };
    const url = new URL(meta.dist?.tarball ?? "");
    if (url.protocol !== "https:" || url.hostname !== "registry.npmjs.org") throw new Error("Unexpected npm tarball location.");
    const buf = Buffer.from(await (await fetch(url, { signal: AbortSignal.timeout(120_000) })).arrayBuffer());
    const [algo, digest] = (meta.dist?.integrity ?? "").split("-");
    if (algo !== "sha512" || (await import("node:crypto")).createHash("sha512").update(buf).digest("base64") !== digest) throw new Error("npm download failed its integrity check.");
    const tgz = join(root, "npm.tgz");
    await new Promise<void>((res, rej) => { const w = createWriteStream(tgz); w.on("error", rej).on("finish", res).end(buf); });
    const r = await capture("tar", ["-xzf", tgz, "-C", root], { timeoutMs: 120_000 });
    if (r.code !== 0) throw new Error(`Could not unpack npm: ${r.stderr.slice(0, 200)}`);
  }
  return { file: process.execPath, args: [cli], env: { ELECTRON_RUN_AS_NODE: "1" } };
}

/** Download the CLI into the app's own folder (no admin rights, no global changes). */
export function installCli(id: CliId): InstallJob {
  const def = id === "custom-cli" ? null : CLI_DEFS[id];
  if (!def?.pkg) throw new Error("This provider cannot be installed automatically.");
  const running = jobs.get(id);
  if (running?.state === "running") return running;
  const job: InstallJob = { state: "running", log: [] };
  jobs.set(id, job);
  const log = (s: string) => { job.log.push(s.slice(0, 500)); if (job.log.length > 200) job.log.shift(); };
  void (async () => {
    try {
      const npm = await ensureNpm(log);
      mkdirSync(cliInstallDir(), { recursive: true });
      const pj = join(cliInstallDir(), "package.json");
      if (!existsSync(pj)) await import("node:fs/promises").then((fs) => fs.writeFile(pj, '{"name":"superman-cli","private":true}'));
      log(`Installing ${def.pkg}…`);
      const r = await capture(npm.file, [...npm.args, "install", "--prefix", cliInstallDir(), "--no-audit", "--no-fund", `${def.pkg}@latest`], { timeoutMs: 600_000, env: npm.env });
      for (const l of (r.stdout + r.stderr).split(/\r?\n/).filter(Boolean).slice(-15)) log(l);
      if (r.code !== 0) throw new Error(`npm exited with ${r.code}`);
      if (!findOnPath(def.bin, [privateBin()])) throw new Error("Installed, but the executable was not found.");
      job.state = "done"; log("Installed. Press Login next.");
    } catch (e) { job.state = "failed"; log(e instanceof Error ? e.message : String(e)); }
  })();
  return job;
}

/* ------------------------------------------------------------------ run */

const MAX_CONCURRENT = 3;
let active = 0;
const waiting: (() => void)[] = [];
async function slot(signal: AbortSignal): Promise<() => void> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((res, rej) => { waiting.push(res); signal.addEventListener("abort", () => rej(signal.reason), { once: true }); });
  active++;
  return () => { active--; waiting.shift()?.(); };
}

export interface CliRunOptions {
  id: CliId; cfg?: CliConfig; model?: string; prompt: string; cwd: string; readOnly: boolean; signal: AbortSignal;
  emit: (event: Draft["event"], data: Record<string, unknown>) => void;
}
const MAX_LINE = 8 * 1024 * 1024;
const MAX_TEXT = 4 * 1024 * 1024;
const MAX_STDOUT = 256 * 1024 * 1024;

/** Runs one prompt; resolves with the final text, rejects with a user-readable error. */
export async function runCli(o: CliRunOptions): Promise<string> {
  const path = resolveCommand(o.id, o.cfg);
  if (!path) throw new Error(`${o.id === "custom-cli" ? "The custom CLI" : CLI_DEFS[o.id].label} is not installed. Open Settings → AI Models & Providers → Subscriptions.`);
  const permission: CliPermission = o.readOnly ? "safe" : o.cfg?.permission ?? "safe";
  const def = o.id === "custom-cli" ? null : CLI_DEFS[o.id];
  const format: CliFormat = def ? def.format ?? "stream-json" : o.cfg?.format ?? "text";
  const args = (def ? def.run(o.model, permission, o.cfg) : (o.cfg?.args ?? []).map((a) => a.replace("{model}", o.model && MODEL_RE.test(o.model) ? o.model : "")))
    // Only providers that require it (Antigravity) receive the prompt in argv; everything else gets it on stdin.
    .map((a) => a.replace("{prompt}", def?.promptInArgv ? o.prompt : ""));
  const release = await slot(o.signal);
  try {
    o.signal.throwIfAborted();
    const child = start(path, args, o.cwd);
    const state = newParseState();
    let stderr = "", text = 0, total = 0, buf = "", skipping = false, truncated = false, timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, (o.cfg?.timeoutSec ?? 1800) * 1000);
    const onAbort = () => killTree(child);
    o.signal.addEventListener("abort", onAbort, { once: true });
    const send = (d: Draft) => {
      if (d.event === "message.delta") {
        const delta = String(d.data.delta ?? "");
        if (text >= MAX_TEXT) { if (!truncated) { truncated = true; o.emit("message.delta", { delta: "\n…[output truncated]" }); } return; }
        text += delta.length;
        state.final = (state.final ?? "") + delta;
      }
      o.emit(d.event, d.data);
    };
    const line = (l: string) => {
      if (!l.trim()) return;
      if (format === "text") return send({ event: "message.delta", data: { delta: `${l}\n` } });
      const drafts = def ? parseJsonLine(def.dialect!, l, state) : parseGenericLine(l, state);
      for (const d of drafts) send(d);
    };
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on("error", reject);
      child.stderr!.on("data", (d: Buffer) => { stderr = (stderr + d).slice(-8000); });
      child.stdout!.setEncoding("utf8");
      child.stdout!.on("data", (chunk: string) => {
        total += chunk.length;
        if (total > MAX_STDOUT) { state.error = "The CLI produced too much output and was stopped."; return killTree(child); }
        buf += chunk;
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!skipping) line(l.replace(/\r$/, "")); skipping = false; }
        if (buf.length > MAX_LINE) { buf = ""; skipping = true; }
      });
      child.stdin!.on("error", () => undefined);
      child.stdin!.end(def?.promptInArgv ? "" : o.prompt);
      child.on("close", resolve);
    }).finally(() => { clearTimeout(timer); o.signal.removeEventListener("abort", onAbort); });
    if (buf.trim() && !skipping) line(buf);
    o.signal.throwIfAborted();
    if (timedOut) throw new Error(`The CLI timed out after ${o.cfg?.timeoutSec ?? 1800}s and was stopped.`);
    let failed = state.error ?? (code === 0 || (def && state.done) ? undefined : stderr || `The CLI exited with code ${code}.`);
    // Antigravity exits 0 with the reason on stderr and no answer on stdout (verified v1.5.20); never report that as success.
    if (!failed && def?.failsOnStderr && !(state.final ?? "").trim() && stderr.trim()) failed = stderr;
    if (failed) { const c = classifyFailure(failed); throw Object.assign(new Error(c.code === "not_logged_in" ? c.message : failed.trim().slice(-1500)), { code: c.code }); }
    // Plain-text CLIs stream line by line with a "\n" after each line; the final answer drops the last one.
    return format === "text" ? (state.final ?? "").replace(/\r?\n$/, "") : state.final ?? "";
  } finally { release(); }
}

/** Tiny test call used before saving a provider ("dry run"): proves install + login with a one-word answer. */
export async function testCli(id: CliId, cfg: CliConfig | undefined, model: string | undefined, cwd: string): Promise<string> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(new Error("The test call timed out.")), 90_000);
  try { return (await runCli({ id, cfg: { ...cfg, permission: "safe" }, model, prompt: "Reply with the single word: ok", cwd, readOnly: true, signal: ac.signal, emit: () => undefined })).trim(); }
  finally { clearTimeout(t); }
}
