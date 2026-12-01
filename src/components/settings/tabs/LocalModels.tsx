"use client";
import { brand, type ModeId } from "@/config/brand";
import { useCallback, useEffect, useState } from "react";
import { WebTerminal } from "@/components/pages/computers/WebTerminal";

type Desktop = { status(): Promise<{ autoStart: boolean; platform: string; version: string }>; setAutoStart(enabled: boolean): Promise<boolean>; updatesEnabled(): Promise<boolean>; setUpdatesEnabled(enabled: boolean): Promise<boolean>; checkForUpdates(): Promise<{ current: string; latest?: string; error?: string }> };
type Entry = { id: string; name?: string; free?: boolean };
type CliNotice = { text: string; url: string; successor?: string };
type CliStatus = { id: string; label: string; state: "not-installed" | "not-logged-in" | "ready"; version?: string; installHint: string; canInstall: boolean; detail?: string; permissionNote: string; notice?: CliNotice; downloadUrl?: string; efforts?: string[] };
type Job = { state: "running" | "done" | "failed"; log: string[] };
type LiveEntry = { count: number; info: string; models: Entry[]; error?: string };
const CLI = ["claude-code", "codex", "antigravity", "gemini-cli", "custom-cli"];
/** Provider grouping: local servers, API keys, then subscriptions. Driving both the picker and the list below. */
const GROUPS: { label: string; ids: string[] }[] = [
  { label: "Local (offline, no key)", ids: ["ollama", "lmstudio"] },
  { label: "Cloud APIs (your own API key)", ids: ["gemini", "openrouter", "openai", "anthropic"] },
  { label: "Subscriptions (your own login)", ids: ["claude-code", "codex", "antigravity", "gemini-cli", "custom-cli"] },
];
const API: Record<string, { label: string; free: boolean; keyUrl?: string; note?: string }> = {
  ollama: { label: "Ollama (local, offline)", free: true },
  lmstudio: { label: "LM Studio / vLLM / llama.cpp (local, offline)", free: true },
  gemini: { label: "Gemini API", free: true, keyUrl: "https://aistudio.google.com/apikey", note: "Free tier with strict rate limits; free-tier prompts may be used by Google." },
  openrouter: { label: "OpenRouter", free: true, keyUrl: "https://openrouter.ai/keys", note: "Models marked Free cost nothing but are heavily rate-limited." },
  openai: { label: "OpenAI API", free: false, keyUrl: "https://platform.openai.com/api-keys" },
  anthropic: { label: "Anthropic API", free: false, keyUrl: "https://console.anthropic.com/settings/keys" },
};
const STATE_LABEL = { "not-installed": "Not installed", "not-logged-in": "Installed, not logged in", ready: "Ready" } as const;
const json = { "Content-Type": "application/json" };

export default function LocalModels() {
  const [provider, setProvider] = useState("ollama");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [modeModels, setModeModels] = useState<Partial<Record<ModeId, string>>>({});
  const [apiKey, setApiKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [listInfo, setListInfo] = useState("");
  const [notice, setNotice] = useState("");
  const [status, setStatus] = useState("");
  const [canSkip, setCanSkip] = useState(false);
  const [autoStart, setAutoStart] = useState<boolean | null>(null);
  const [updates, setUpdates] = useState<boolean | null>(null);
  const [updateNote, setUpdateNote] = useState("");
  const [backupNote, setBackupNote] = useState("");
  const [cli, setCli] = useState<CliStatus[]>([]);
  const [jobs, setJobs] = useState<Record<string, Job | undefined>>({});
  const [permission, setPermission] = useState("safe");
  const [effort, setEffort] = useState("");
  const [live, setLive] = useState<Record<string, LiveEntry>>({});
  const [refreshing, setRefreshing] = useState<Record<string, boolean>>({});
  const [refreshNote, setRefreshNote] = useState("");
  const [custom, setCustom] = useState({ command: "", args: "{model}", format: "text" });
  const [terminal, setTerminal] = useState<string | null>(null);
  const desktop = () => (window as typeof window & { desktop?: Desktop }).desktop;
  const isCli = CLI.includes(provider);
  const local = provider === "ollama" || provider === "lmstudio";
  const field = "w-full rounded-lg border border-[var(--om-border)] bg-transparent p-3";

  const loadModels = useCallback(async (p: string, refresh: boolean, key?: string, base?: string) => {
    setListInfo("Loading models…");
    try {
      const res = await fetch("/api/local/models", { method: "POST", headers: json, body: JSON.stringify({ provider: p, refresh, ...(base?.trim() ? { baseUrl: base.trim() } : {}), ...(key ? { apiKey: key } : {}) }) });
      const body = await res.json(); if (!res.ok) throw new Error(body.error);
      setEntries(body.entries);
      const when = body.fetchedAt ? new Date(body.fetchedAt).toLocaleString() : "";
      setListInfo(`${body.entries.length} models · ${body.source === "live" ? `updated ${when}` : body.source === "cache" ? `cached ${when}` : "built-in fallback list (live list unavailable)"}${body.error ? ` · ${body.error}` : ""}`);
      setNotice(body.savedCheck && !body.savedCheck.available ? body.savedCheck.notice : "");
    } catch (error) { setListInfo(error instanceof Error ? error.message : "Could not load models"); }
  }, []);
  const loadCli = useCallback(() => fetch("/api/local/providers/cli").then((r) => r.ok ? r.json() : null).then((b) => { if (b) { setCli(b.providers); setJobs(b.jobs); } }).catch(() => undefined), []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/local/models").then(async (res) => { if (!res.ok) throw new Error("Model settings are available in local desktop mode."); return res.json(); }).then((config) => {
      if (cancelled) return;
      const p = config.provider === "none" ? "ollama" : config.provider;
      setProvider(p); setModel(config.model === "local" || config.model === "auto" ? "" : config.model); setHasKey(config.hasApiKey); setBaseUrl(config.baseUrl || ""); setModeModels(config.modeModels || {});
      if (config.cli) { setPermission(config.cli.permission || "safe"); setEffort(config.cli.effort || ""); setCustom({ command: config.cli.command || "", args: (config.cli.args || ["{model}"]).join(" "), format: config.cli.format || "text" }); }
      if (config.savedCheck && !config.savedCheck.available) setNotice(config.savedCheck.notice);
      void loadModels(p, false, undefined, config.baseUrl);
    }).catch((error) => { if (!cancelled) setStatus(String(error.message)); });
    desktop()?.status().then((info) => { if (!cancelled) setAutoStart(info.autoStart); });
    desktop()?.updatesEnabled().then((on) => { if (!cancelled) setUpdates(on); });
    void loadCli();
    return () => { cancelled = true; };
  }, [loadModels, loadCli]);
  useEffect(() => {
    if (!Object.values(jobs).some((j) => j?.state === "running")) return;
    const t = setInterval(() => void loadCli(), 1500);
    return () => clearInterval(t);
  }, [jobs, loadCli]);

  function choose(next: string) { setProvider(next); setModel(""); setEntries([]); setHasKey(false); setBaseUrl(""); setApiKey(""); setModeModels({}); setCanSkip(false); setNotice(""); setEffort(""); void loadModels(next, false); }

  /** Fetches one provider's own model list. Never invents names: a failure is shown as the provider's error. */
  async function refreshProvider(id: string, refresh = true) {
    setRefreshing((r) => ({ ...r, [id]: true }));
    try {
      const body: Record<string, unknown> = { provider: id, refresh };
      if (id === provider && API[id] && apiKey) body.apiKey = apiKey;
      // Built-in CLIs take no custom config here; sending none keeps a saved custom-cli path from leaking across providers.
      if (CLI.includes(id)) body.cli = {};
      const res = await fetch("/api/local/models", { method: "POST", headers: json, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load models.");
      const when = data.fetchedAt ? new Date(data.fetchedAt).toLocaleString() : "";
      const info = data.source === "live" ? `live · ${when}` : data.source === "cache" ? `cached · ${when}` : "built-in fallback list";
      setLive((l) => ({ ...l, [id]: { count: data.entries.length, models: data.entries, info, error: data.error } }));
    } catch (error) {
      setLive((l) => ({ ...l, [id]: { count: 0, models: [], info: "not loaded", error: error instanceof Error ? error.message : "Could not load models" } }));
    } finally { setRefreshing((r) => ({ ...r, [id]: false })); }
  }
  async function refreshAll() {
    const targets = [...Object.keys(API), ...CLI];
    setRefreshNote(`Asking ${targets.length} providers…`);
    await Promise.all(targets.map((id) => refreshProvider(id, true)));
    setRefreshNote("Done. Providers without a key or login report that instead of a model list.");
  }
  async function save(skipTest = false) {
    setStatus(skipTest ? "Saving…" : "Testing the model, then saving…"); setCanSkip(false);
    try {
      const cliCfg = provider === "custom-cli" ? { command: custom.command.trim(), args: custom.args.split(/\s+/).filter(Boolean), format: custom.format, permission } : isCli ? { permission, ...(provider === "antigravity" && effort ? { effort } : {}) } : undefined;
      const res = await fetch("/api/local/models", { method: "PUT", headers: json, body: JSON.stringify({ provider, model: model.trim() || (isCli ? "auto" : ""), modeModels, skipTest, ...(cliCfg ? { cli: cliCfg } : {}), ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}), ...(apiKey && !isCli ? { apiKey } : {}) }) });
      const body = await res.json(); if (!res.ok) { setCanSkip(Boolean(body.canSkip)); throw new Error(body.error); }
      setHasKey(Boolean(apiKey) || hasKey); setApiKey(""); setNotice(""); setStatus("Saved. New tasks will use this model.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Save failed"); }
  }
  async function install(id: string) {
    const res = await fetch("/api/local/providers/cli", { method: "POST", headers: json, body: JSON.stringify({ id, action: "install" }) });
    const body = await res.json(); if (!res.ok) setStatus(body.error); else { setJobs((j) => ({ ...j, [id]: body.job })); void loadCli(); }
  }
  async function login(id: string) {
    const res = await fetch("/api/local/providers/cli", { method: "POST", headers: json, body: JSON.stringify({ id, action: "login" }) });
    const body = await res.json(); if (!res.ok) setStatus(body.error); else setTerminal(`${body.line}\r`);
  }

  return <section className="space-y-5 p-8 text-[var(--om-text-1)]">
    <h2 className="text-xl font-medium">AI Models & Providers</h2>
    <p>Your tasks, files, and database stay on this computer. Local models need no API key. Cloud providers and subscription CLIs receive your prompts and tool results when selected.</p>

    <h3 className="text-lg font-medium">Subscriptions (use your own paid plan, no API key)</h3>
    <p className="text-sm">SuperMan downloads the official CLI into its own folder when you press Install, then you log in once in the built-in terminal. The CLI keeps its own login: SuperMan never reads or stores its tokens. Provider terms differ: use only your own subscription, on your own computer.</p>
    <div className="space-y-3">{cli.map((c) => { const job = jobs[c.id]; return <div key={c.id} className={`${field} space-y-2 ${provider === c.id ? "ring-1 ring-[var(--om-border)]" : ""}`}>
      <div className="flex flex-wrap items-center gap-3"><strong>{c.label}</strong><span>{STATE_LABEL[c.state]}{c.version ? ` · ${c.version}` : ""}</span></div>
      {c.detail && <p className="text-sm">{c.detail}</p>}
      {c.notice && <div role="note" className="space-y-1 rounded-lg border p-3 text-sm">
        <p>{c.notice.text}</p>
        <p><a className="underline" href={c.notice.url} target="_blank" rel="noreferrer">Migration guide</a>
          {c.downloadUrl ? <> · <a className="underline" href={c.downloadUrl} target="_blank" rel="noreferrer">Download Antigravity</a></> : null}</p>
      </div>}
      <div className="flex flex-wrap gap-2">
        {c.state === "not-installed" && c.canInstall && <button className="rounded-lg border px-3 py-2" disabled={job?.state === "running"} onClick={() => install(c.id)}>{job?.state === "running" ? "Downloading…" : "Download & install"}</button>}
        {c.state === "not-logged-in" && c.id !== "custom-cli" && <button className="rounded-lg border px-3 py-2" onClick={() => login(c.id)}>Login</button>}
        {c.state === "ready" && c.id !== "custom-cli" && <button className="rounded-lg border px-3 py-2" onClick={() => login(c.id)}>Re-login</button>}
        {c.state !== "not-installed" && <button className="rounded-lg border px-3 py-2" onClick={() => choose(c.id)}>Use this provider</button>}
        {c.notice?.successor && CLI.includes(c.notice.successor) && <button className="rounded-lg border px-3 py-2" onClick={() => choose(c.notice!.successor!)}>Switch to Antigravity</button>}
        {c.downloadUrl && <a className="rounded-lg border px-3 py-2" href={c.downloadUrl} target="_blank" rel="noreferrer">Download Antigravity App</a>}
        <button className="rounded-lg border px-3 py-2" onClick={() => void loadCli()}>Re-check</button>
      </div>
      {c.state === "not-installed" && <p className="text-sm">Manual install: <code>{c.installHint}</code></p>}
      {job && <pre className="max-h-32 overflow-auto text-xs">{job.log.slice(-6).join("\n")}</pre>}
    </div>; })}</div>
    <p className="text-sm">{cli[0]?.permissionNote}</p>
    {terminal && <div className="space-y-2"><div className="flex items-center justify-between"><span>Complete the login in this terminal, then press Re-check.</span><button className="rounded-lg border px-3 py-2" onClick={() => { setTerminal(null); void loadCli(); }}>Close</button></div><div className="h-72 overflow-hidden rounded-lg border"><WebTerminal computerId="local-host" initialInput={terminal} className="h-full" /></div></div>}

    <h3 className="text-lg font-medium">Provider</h3>
    <label className="block space-y-2"><span>Active provider</span><select className={field} value={provider} onChange={(event) => choose(event.target.value)}>
      {GROUPS.map((group) => <optgroup key={group.label} label={group.label}>
        {group.ids.map((id) => <option key={id} value={id}>{API[id]?.label ?? cli.find((c) => c.id === id)?.label ?? id}{API[id]?.free ? " · Free option" : ""}</option>)}
      </optgroup>)}
    </select></label>

    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <strong>Models by provider</strong>
        <button className="rounded-lg border px-3 py-2" onClick={() => void refreshAll()}>Refresh all providers</button>
        {refreshNote && <span className="text-sm" role="status">{refreshNote}</span>}
      </div>
      <p className="text-sm">Each list is the provider&apos;s own answer, with the time SuperMan fetched it. &quot;Built-in fallback list&quot; means the provider could not be reached and nothing was cached; &quot;not loaded&quot; with an error means no key, no login or no network. No model names are invented here.</p>
      <div className="grid gap-3 md:grid-cols-2">{GROUPS.flatMap((group) => group.ids.map((id) => {
        const l = live[id];
        const label = API[id]?.label ?? cli.find((c) => c.id === id)?.label ?? id;
        return <div key={id} className={`${field} space-y-2`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{label}</strong>
            <button className="rounded-lg border px-3 py-2" disabled={refreshing[id]} onClick={() => void refreshProvider(id)}>{refreshing[id] ? "Fetching…" : l ? "Refresh" : "Load models"}</button>
          </div>
          <p className="text-sm">{l ? `${l.count} model${l.count === 1 ? "" : "s"} · ${l.info}` : "Not loaded yet."}{l?.error ? ` · ${l.error}` : ""}</p>
          {l && l.models.length > 0 && <div className="flex flex-wrap gap-2">{l.models.slice(0, 24).map((m) => <button key={m.id} className="rounded border px-2 py-1 text-xs" onClick={() => { choose(id); setModel(m.id); }}>{m.free ? "Free · " : ""}{m.id}</button>)}{l.models.length > 24 && <span className="text-xs">+{l.models.length - 24} more</span>}</div>}
        </div>;
      }))}</div>
    </div>
    {API[provider]?.note && <p className="text-sm">{API[provider].note}</p>}
    {API[provider]?.keyUrl && <p className="text-sm"><a className="underline" href={API[provider].keyUrl} target="_blank" rel="noreferrer">Get an API key{API[provider].free ? " (free)" : ""}</a></p>}
    {notice && <p role="alert" className="rounded-lg border p-3">{notice}</p>}
    {provider === "custom-cli" && <div className="space-y-3">
      <label className="block space-y-2"><span>Executable (full path)</span><input className={field} value={custom.command} onChange={(e) => setCustom({ ...custom, command: e.target.value })} /></label>
      <label className="block space-y-2"><span>Arguments (the prompt is sent on stdin; <code>{"{model}"}</code> is replaced)</span><input className={field} value={custom.args} onChange={(e) => setCustom({ ...custom, args: e.target.value })} /></label>
      <label className="block space-y-2"><span>Output format</span><select className={field} value={custom.format} onChange={(e) => setCustom({ ...custom, format: e.target.value })}><option value="text">Plain text</option><option value="json-lines">JSON lines</option><option value="stream-json">Stream JSON</option></select></label>
    </div>}
    {isCli && <label className="block space-y-2"><span>CLI permissions</span><select className={field} value={permission} onChange={(e) => setPermission(e.target.value)}>
      <option value="safe">Safest: read-only / plan mode (default)</option><option value="edits">Allow file edits in the workspace</option><option value="full">Full access, no prompts (dangerous)</option></select></label>}
    {provider === "antigravity" && <div className="space-y-2">
      <label className="block space-y-2"><span>Reasoning effort (the CLI&apos;s own values, from `agy --help`)</span><select className={field} value={effort} onChange={(e) => setEffort(e.target.value)}>
        <option value="">CLI default</option>
        {(cli.find((c) => c.id === "antigravity")?.efforts ?? ["low", "medium", "high", "xhigh", "max"]).map((v) => <option key={v} value={v}>{v}</option>)}
      </select></label>
      <p className="text-sm">Antigravity CLI has no stdin mode, so SuperMan passes the prompt as the value of `-p=…`. While a task runs, that prompt is visible to process listers on this machine — do not run secrets-bearing prompts through it.</p>
    </div>}
    <label className="block space-y-2"><span>Model {isCli ? "(blank = the CLI's own default)" : ""}</span><input className={field} list="local-models" value={model} onChange={(event) => setModel(event.target.value)} placeholder="Pick from the live list" /><datalist id="local-models">{entries.map((m) => <option key={m.id} value={m.id}>{m.free ? "Free · " : ""}{m.name ?? ""}</option>)}</datalist></label>
    <div className="flex flex-wrap items-center gap-3"><button className="rounded-lg border px-3 py-2" onClick={() => void loadModels(provider, true, apiKey || undefined, baseUrl)}>Refresh models</button><span className="text-sm" role="status">{listInfo}</span></div>
    {entries.some((m) => m.free) && <p className="text-sm">Free models: {entries.filter((m) => m.free).length} (marked Free in the list). Expect rate limits.</p>}
    {!local && !isCli && <label className="block space-y-2"><span>API key {hasKey ? "(saved securely; leave blank to keep)" : ""}</span><input type="password" autoComplete="off" className={field} value={apiKey} onChange={(event) => setApiKey(event.target.value)} onBlur={() => apiKey && void loadModels(provider, true, apiKey, baseUrl)} /></label>}
    {!isCli && <label className="block space-y-2"><span>Server base URL (optional)</span><input className={field} value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder={local ? "http://127.0.0.1:11434/v1" : "Provider's official HTTPS endpoint"} /></label>}
    <details className="space-y-3"><summary>Model per mode (blank uses the default above)</summary>{(Object.keys(brand.modes) as ModeId[]).map(mode => <label key={mode} className="block space-y-2"><span>{brand.modes[mode].label}</span><input className={field} list="local-models" value={modeModels[mode] || ""} onChange={event => setModeModels(previous => ({ ...previous, [mode]: event.target.value }))} placeholder={model || "Default model"} /></label>)}</details>
    <button className={field} disabled={!isCli && !model.trim()} onClick={() => save(false)}>Test & save model configuration</button>
    {canSkip && <button className={field} onClick={() => save(true)}>Save anyway (skip the test)</button>}
    <p role="status">{status}</p>
    <h3 className="text-lg font-medium">Local hardware & background services</h3>
    <p>This laptop is the protected host computer. There are no VM charges or credit top-ups. Keep the application running in the system tray for scheduled automations.</p>
    {autoStart !== null && <label className="flex items-center gap-3"><input type="checkbox" checked={autoStart} onChange={async (event) => { const enabled = await desktop()?.setAutoStart(event.target.checked); if (enabled !== undefined) setAutoStart(enabled); }} />Launch automatically when computer starts</label>}
    <div className="space-y-2">
      <h3 className="text-lg font-medium">Backup & restore</h3>
      <p>A backup holds your database and <code>secrets.json</code>. Without the original keys, saved credentials cannot be read, so keep the file private like a password.</p>
      <a className={field + " block"} href="/api/local/backup" download>Download backup</a>
      <label className={field + " block"}>Restore from backup…<input type="file" accept="application/json,.json" className="hidden" onChange={async (event) => {
        const file = event.target.files?.[0]; if (!file) return;
        const res = await fetch("/api/local/backup", { method: "POST", body: file });
        const body = await res.json().catch(() => ({}));
        setBackupNote(res.ok ? String(body.note) : String(body.error ?? "Restore failed"));
        event.target.value = "";
      }} /></label>
      <p role="status">{backupNote}</p>
    </div>
    {updates !== null && <div className="space-y-2">
      <label className="flex items-center gap-3"><input type="checkbox" checked={updates} onChange={async (event) => { const on = await desktop()?.setUpdatesEnabled(event.target.checked); if (on !== undefined) setUpdates(on); }} />Check GitHub Releases daily for new versions (notification only; nothing is installed automatically)</label>
      <button className={field} onClick={async () => { setUpdateNote("Checking…"); const r = await desktop()?.checkForUpdates(); setUpdateNote(!r ? "" : r.error ? `Update check failed: ${r.error}` : r.latest && r.latest !== r.current ? `Version ${r.latest} is available.` : `You are on the latest version (${r.current}).`); }}>Check for updates now</button>
      <p role="status">{updateNote}</p>
    </div>}
  </section>;
}
