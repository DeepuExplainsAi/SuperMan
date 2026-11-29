import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { randomBytes } from "node:crypto";
import { app, desktopCapturer, BrowserWindow, screen, Menu, Tray, nativeImage, shell, ipcMain, session, dialog } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import { join, resolve } from "node:path";
import { mkdirSync, writeFileSync, existsSync, unlinkSync, readFileSync } from "node:fs";
import { brand } from "../src/config/brand";
import { appDataDir, workspaceDir } from "../src/lib/local/paths";
import { migrateLegacyData } from "../src/lib/local/legacy";

// Respect the same explicit data override as the backend (also isolates packaged-app acceptance tests).
if (process.env.SUPERMAN_APP_DATA) {
  const data = resolve(process.env.SUPERMAN_APP_DATA);
  mkdirSync(data, { recursive: true });
  app.setPath("userData", data);
} else {
  // Before Electron creates its own folder: copy (never move) data of the pre-rename app, then use our data directory.
  migrateLegacyData({ appData: appDataDir(), workspace: process.env.SUPERMAN_WORKSPACE ? null : workspaceDir() });
  app.setPath("userData", appDataDir());
}

let window: BrowserWindow | null = null;
let tray: Tray;
let backend: ChildProcess | undefined;
let quitting = false;
let backendReady = false;
let port = Number(process.env.SUPERMAN_APP_PORT || 3000);
let origin = `http://127.0.0.1:${port}`;
/** The preferred port when free, else any free loopback port, so a busy 3000/8642/8643/8644 never blocks startup. */
function freePort(preferred: number): Promise<number> {
  const listen = (n: number) => new Promise<number>((res, rej) => {
    const probe = createNetServer();
    probe.once("error", rej);
    probe.listen(n, "127.0.0.1", () => { const bound = (probe.address() as { port: number }).port; probe.close(() => res(bound)); });
  });
  return listen(preferred).catch(() => listen(0));
}
const LOADING = "data:text/html;charset=utf-8," + encodeURIComponent(`<body style="margin:0;display:grid;place-items:center;height:100vh;background:#171717;color:#bbb;font:15px system-ui">Starting ${brand.name}…</body>`);
const autoFile = join(process.env.XDG_CONFIG_HOME || join(app.getPath("home"), ".config"), "autostart", `${brand.wordmark}.desktop`);
function startsAtLogin(): boolean {
  return process.platform === "linux" ? existsSync(autoFile) : app.getLoginItemSettings().openAtLogin;
}
function autoStart(enabled: boolean): void {
  if (process.platform !== "linux") app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: false });
  else if (enabled) {
    mkdirSync(join(autoFile, ".."), { recursive: true });
    writeFileSync(autoFile, `[Desktop Entry]\nType=Application\nName=${brand.name}\nExec="${process.env.APPIMAGE || process.execPath}"\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`, { mode: 0o600 });
  } else if (existsSync(autoFile)) unlinkSync(autoFile);
}
/* Update check against GitHub Releases. Builds are unsigned, so this only notifies; the user downloads and verifies the installer. */
const RELEASES_API = "https://api.github.com/repos/DeepuExplainsAi/SuperMan/releases/latest";
const updatesFile = () => join(app.getPath("userData"), "updates.json");
function updateSettings(): { enabled: boolean; notified?: string } {
  try { return { enabled: true, ...JSON.parse(readFileSync(updatesFile(), "utf8")) }; } catch { return { enabled: true }; }
}
function saveUpdateSettings(patch: Partial<ReturnType<typeof updateSettings>>): void {
  writeFileSync(updatesFile(), JSON.stringify({ ...updateSettings(), ...patch }), { mode: 0o600 });
}
const newer = (a: string, b: string) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function checkForUpdates(manual: boolean): Promise<{ current: string; latest?: string; url?: string; error?: string }> {
  const current = app.getVersion();
  try {
    const res = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}`);
    const release = await res.json() as { tag_name?: string; html_url?: string };
    const latest = String(release.tag_name ?? "").replace(/^v/, "");
    const url = typeof release.html_url === "string" && release.html_url.startsWith("https://github.com/") ? release.html_url : undefined;
    if (latest && url && newer(latest, current) && (manual || updateSettings().notified !== latest)) {
      saveUpdateSettings({ notified: latest });
      const { response } = await dialog.showMessageBox({ type: "info", message: `${brand.name} ${latest} is available`, detail: `You have ${current}. Download it from the release page and compare the SHA256SUMS file before installing.`, buttons: ["Open release page", "Later"], defaultId: 0, cancelId: 1 });
      if (response === 0) void shell.openExternal(url);
    }
    return { current, latest, url };
  } catch (error) { return { current, error: error instanceof Error ? error.message : String(error) }; }
}
function startUpdateChecks(): void {
  if (!app.isPackaged || process.env.SUPERMAN_APP_DATA) return;
  const tick = () => { if (updateSettings().enabled) void checkForUpdates(false); };
  setTimeout(tick, 30_000); setInterval(tick, 24 * 3600 * 1000).unref();
}
function updateTray(): void {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Workspace", click: () => openWorkspace() },
    { label: "New Task", click: () => openWorkspace("/app") },
    { label: "Launch automatically when computer starts", type: "checkbox", checked: startsAtLogin(), click: (item) => { autoStart(item.checked); updateTray(); } },
    { type: "separator" }, { label: "Quit Completely", click: () => app.quit() },
  ]));
}
function openWorkspace(path = "/app"): void {
  if (quitting) return;
  if (window) { window.show(); window.focus(); if (backendReady && !window.webContents.getURL().startsWith(origin)) void window.loadURL(origin + path); return; }
  window = new BrowserWindow({ width: 1380, height: 900, minWidth: 900, minHeight: 600, title: brand.name, backgroundColor: "#171717",
    webPreferences: { preload: join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true } });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !url.startsWith(origin + "/")) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => { if (new URL(url).origin !== origin) { event.preventDefault(); if (/^https?:/.test(url)) void shell.openExternal(url); } });
  window.on("close", (event) => { if (!quitting) { event.preventDefault(); window?.hide(); } });
  window.on("closed", () => { window = null; });
  void window.loadURL(backendReady ? origin + path : LOADING);
}
async function ready(): Promise<void> {
  if (!process.env.SUPERMAN_DESKTOP_DEV) {
    port = await freePort(port); origin = `http://127.0.0.1:${port}`;
    for (const [name, preferred] of [["SUPERMAN_AGENT_PORT", 8642], ["SUPERMAN_WS_PORT", 8643], ["SUPERMAN_CAPTURE_PORT", 8644]] as const)
      process.env[name] = String(await freePort(Number(process.env[name] || preferred)));
  }
  process.env.SUPERMAN_CAPTURE_TOKEN ??= randomBytes(32).toString("hex");
  process.env.SUPERMAN_DESKTOP_INSTANCE_TOKEN ??= randomBytes(32).toString("hex");
  const capture = createServer(async (req, res) => {
    if (req.headers.origin || req.headers.authorization !== `Bearer ${process.env.SUPERMAN_CAPTURE_TOKEN}`) { res.writeHead(403); res.end(); return; }
    try {
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: screen.getPrimaryDisplay().size });
      const image = sources[0]?.thumbnail;
      if (!image || image.isEmpty()) throw new Error("Screen capture permission denied");
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" }); res.end(image.toPNG());
    } catch { res.writeHead(503); res.end("Screen capture unavailable"); }
  });
  await new Promise<void>((resolve, reject) => { capture.once("error", reject); capture.listen(Number(process.env.SUPERMAN_CAPTURE_PORT), "127.0.0.1", resolve); });
  app.on("before-quit", () => { capture.closeAllConnections(); capture.close(); });
  if (!process.env.SUPERMAN_DESKTOP_DEV) {
    const root = join(process.resourcesPath, "server");
    openWorkspace();
    backend = spawn(process.execPath, [join(root, "server.js")], { cwd: root, env: {
      ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_ENV: "production", SUPERMAN_LOCAL_MODE: "1", HOSTNAME: "127.0.0.1", PORT: String(port),
      SUPERMAN_APP_DATA: app.getPath("userData"), SUPERMAN_MIGRATIONS_DIR: join(root, "supabase", "migrations"),
    }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    backend.on("error", () => { if (!quitting) { dialog.showErrorBox(brand.name, "The local server could not start."); app.quit(); } });
    backend.on("exit", (code) => { if (!quitting) { dialog.showErrorBox(brand.name, `The local server exited (${code}). Restart the application.`); app.quit(); } });
    backend.stderr?.on("data", (data) => process.stderr.write(data));
    backend.stdout?.on("data", (data) => process.stdout.write(data));
  }
  const trusted = (url: string) => { try { return new URL(url).origin === origin; } catch { return false; } };
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => callback(trusted(contents.getURL()) && new URL(contents.getURL()).pathname.startsWith("/app") && permission === "media" && (!("mediaTypes" in details) || (details.mediaTypes ?? []).every((type: string) => type === "audio"))));
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => trusted(requestingOrigin) && permission === "media");
  ipcMain.handle("desktop:status", (event) => {
    if (!trusted(event.senderFrame?.url ?? "")) throw new Error("Untrusted frame");
    return { platform: process.platform, autoStart: startsAtLogin(), version: app.getVersion() };
  });
  ipcMain.handle("desktop:auto-start", (event, enabled: unknown) => {
    if (!trusted(event.senderFrame?.url ?? "") || typeof enabled !== "boolean") throw new Error("Invalid request");
    autoStart(enabled); updateTray(); return startsAtLogin();
  });
  ipcMain.handle("desktop:updates", (event) => { if (!trusted(event.senderFrame?.url ?? "")) throw new Error("Untrusted frame"); return updateSettings().enabled; });
  ipcMain.handle("desktop:set-updates", (event, enabled: unknown) => {
    if (!trusted(event.senderFrame?.url ?? "") || typeof enabled !== "boolean") throw new Error("Invalid request");
    saveUpdateSettings({ enabled }); return enabled;
  });
  ipcMain.handle("desktop:check-updates", (event) => { if (!trusted(event.senderFrame?.url ?? "")) throw new Error("Untrusted frame"); return checkForUpdates(true); });
  startUpdateChecks();
  const icon = nativeImage.createFromPath(join(app.isPackaged ? process.resourcesPath : process.cwd(), "public", "brand", "icon.png"));
  tray = new Tray(icon.resize({ width: 22, height: 22 })); tray.setToolTip(brand.name); tray.on("click", () => openWorkspace()); updateTray();
  const marker = join(app.getPath("userData"), "desktop-initialized");
  if (!existsSync(marker)) { autoStart(true); mkdirSync(app.getPath("userData"), { recursive: true }); writeFileSync(marker, "1"); updateTray(); }
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try { const res = await fetch(origin + "/api/local/ready", { headers: { Authorization: `Bearer ${process.env.SUPERMAN_DESKTOP_INSTANCE_TOKEN}` }, signal: AbortSignal.timeout(1000) }); if (res.ok && (await res.json()).ready === true) { backendReady = true; if (window) void window.loadURL(origin + "/app"); else openWorkspace(); return; } } catch { /* server warming */ }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error("The local server did not become ready within two minutes.");
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => openWorkspace());
  app.whenReady().then(ready).catch((error) => { dialog.showErrorBox(brand.name, String(error)); app.quit(); });
  app.on("activate", () => openWorkspace());
  app.on("window-all-closed", () => { /* Tray keeps automations running. */ });
  app.on("before-quit", () => { quitting = true; backend?.kill(); });
  // Do not let the application exit until the embedded backend has really stopped (SIGKILL after 4 s).
  app.on("will-quit", (event) => {
    const child = backend;
    if (!child || child.exitCode !== null || child.signalCode) return;
    event.preventDefault();
    const force = setTimeout(() => child.kill("SIGKILL"), 4000);
    child.once("exit", () => { clearTimeout(force); backend = undefined; app.quit(); });
    child.kill();
  });
}
