// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
"use client";

/**
 * Settings → Connectors. Live data: apps signed in on the user's agent computer
 * (Orgo / Composio) plus custom MCP servers and APIs. A card opens the connector dialog (connect, reconnect, remove).
 */
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import { useThemeClass } from "@/components/modals/theme";
import { ConnectorDialog, ConnectorLogo, CustomConnectorDialog, type CustomMode } from "@/components/pages/plugins/connector-ui";
import { Button, DIVIDER, Pane, SearchField, cn } from "@/components/settings/ui";
import type { ConnectorView } from "@/lib/connectors/catalog";
import { useConnectors } from "@/lib/connectors/client";

/** Kept for older imports; selections now live in the composer store and the server. */
export const CONNECTORS_ADDED_KEY = "connectors.added";
export const DEFAULT_ADDED: string[] = [];

const MENU_ITEM = "flex h-[32px] cursor-pointer select-none items-center rounded-[8px] px-[10px] text-[14px] leading-[20px] outline-none data-[highlighted]:bg-[var(--om-fill)]";

const CARD = cn("flex h-[76px] min-w-0 cursor-pointer items-center gap-[12px] rounded-[12px] border p-[12px] text-left outline-none transition-colors hover:bg-[var(--om-fill-subtle)] focus-visible:border-[var(--om-border-focus)]", DIVIDER);

function Card({ connector, onOpen }: { connector: ConnectorView; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-label={connector.connected ? `Manage ${connector.name}` : `Connect ${connector.name}`} className={CARD}>
      <ConnectorLogo connector={connector} tile={40} mark={20} radius={8} />
      <span className="flex min-w-0 flex-1 flex-col items-start justify-center">
        <span className="w-full truncate text-[14px] font-medium leading-[20px] text-[var(--om-text-1)]">{connector.name}</span>
        <span className="line-clamp-2 w-full break-words text-[12px] leading-[16px] text-[var(--om-text-3)]">{connector.description}</span>
      </span>
      {connector.connected ? (
        <Check size={16} strokeWidth={2} aria-hidden="true" className="mx-[8px] shrink-0 text-[var(--om-icon-2)]" />
      ) : (
        <Plus size={16} strokeWidth={2} aria-hidden="true" className="mx-[8px] shrink-0 text-[var(--om-icon-2)]" />
      )}
    </button>
  );
}

type ComposioToolkit = { slug: string; name: string; category?: string; tools?: number };
type ComposioConnection = { id: string; toolkit: string; status: string };
type ComposioState = { configured: boolean; verified: boolean; savedAt?: string; checkedAt?: string; toolkits: ComposioToolkit[]; connections: ComposioConnection[]; error?: string };
const INPUT = "w-full rounded-[8px] border px-[10px] py-[8px] text-[14px] outline-none " + DIVIDER;
const SMALL = "rounded-[8px] border px-[10px] py-[6px] text-[13px] outline-none " + DIVIDER;

/**
 * Composio connector: paste the project API key from composio.dev, SuperMan verifies it against Composio's own API and
 * lists that account's live toolkits and connected accounts. Nothing is hardcoded and a refusal is shown as it came.
 */
function ComposioCard() {
  const [status, setStatus] = useState<ComposioState | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/connectors/composio", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Composio status is unavailable.");
      setStatus(body as ComposioState);
    } catch (error) { setNote(error instanceof Error ? error.message : "Composio status is unavailable."); }
  }, []);
  useEffect(() => {
    // Fetched here (not by calling load()) so the effect body only starts an external request; state lands in callbacks.
    let alive = true;
    fetch("/api/connectors/composio", { cache: "no-store" })
      .then((res) => res.json().then((body) => ({ res, body })))
      .then(({ res, body }) => {
        if (!alive) return;
        if (!res.ok) throw new Error(body.error || "Composio status is unavailable.");
        setStatus(body as ComposioState);
      })
      .catch((error: unknown) => { if (alive) setNote(error instanceof Error ? error.message : "Composio status is unavailable."); });
    return () => { alive = false; };
  }, []);

  async function connect() {
    setBusy("connect"); setNote("Asking Composio to verify this key…");
    try {
      const res = await fetch("/api/connectors/composio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: apiKey.trim() }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Composio refused the key.");
      setStatus(body as ComposioState);
      setNote(body.error ? String(body.error) : `Connected. ${body.toolkits.length} toolkits loaded live from Composio.`);
    } catch (error) { setNote(error instanceof Error ? error.message : "Composio refused the key."); }
    finally { setBusy(""); }
  }
  async function forget() {
    setBusy("forget");
    try { await fetch("/api/connectors/composio", { method: "DELETE" }); setApiKey(""); setNote("Key removed from this computer."); await load(); }
    finally { setBusy(""); }
  }
  async function addMcp() {
    if (!apiKey.trim()) { setNote("Paste the key again to add the MCP server; the stored key is never sent back to this page."); return; }
    setBusy("mcp"); setNote("Testing Composio's MCP endpoint…");
    try {
      const res = await fetch("/api/connectors/custom", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "mcp", name: "Composio", transport: "http", url: "https://connect.composio.dev/mcp", headers: { Authorization: `Bearer ${apiKey.trim()}` } }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error([body.error, body.detail].filter(Boolean).join(" — ") || "The MCP endpoint did not answer.");
      setNote(`Added as an MCP connector with ${Array.isArray(body.connector?.tools) ? body.connector.tools.length : 0} tools.`);
    } catch (error) { setNote(error instanceof Error ? error.message : "The MCP endpoint did not answer."); }
    finally { setBusy(""); }
  }

  return <div className={cn("space-y-[10px] rounded-[12px] border p-[12px]", DIVIDER)}>
    <div className="flex flex-wrap items-center gap-[8px]">
      <strong className="text-[14px] font-medium">Composio</strong>
      <span className="text-[12px] text-[var(--om-text-3)]">{status ? (status.configured ? (status.verified ? "Connected" : "Key saved, not verified") : "Not connected") : "Checking…"}</span>
      {status?.checkedAt ? <span className="text-[12px] text-[var(--om-text-4)]">live check {new Date(status.checkedAt).toLocaleTimeString()}</span> : null}
    </div>
    <p className="text-[12px] leading-[16px] text-[var(--om-text-3)]">Bring your own Composio project: the key is stored encrypted on this computer and sent only to backend.composio.dev. Toolkits and connected accounts below are that account&apos;s live answer.</p>
    <div className="flex flex-wrap items-center gap-[8px]">
      <input className={cn(INPUT, "min-w-[220px] flex-1")} type="password" autoComplete="off" placeholder={status?.configured ? "Key saved — paste again to replace it" : "Composio project API key (comp_…)"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
      <button className={SMALL} disabled={!apiKey.trim() || busy !== ""} onClick={() => void connect()}>{busy === "connect" ? "Verifying…" : status?.configured ? "Replace key" : "Connect"}</button>
      <button className={SMALL} disabled={busy !== ""} onClick={() => void load()}>Re-check</button>
      {status?.configured ? <button className={SMALL} disabled={busy !== ""} onClick={() => void forget()}>Forget</button> : null}
      {status?.verified ? <button className={SMALL} disabled={busy !== ""} onClick={() => void addMcp()}>{busy === "mcp" ? "Testing…" : "Add as MCP server"}</button> : null}
    </div>
    {status?.error ? <p className="text-[12px] text-[var(--om-text-3)]">{status.error}</p> : null}
    {status?.toolkits.length ? <div className="flex flex-wrap gap-[4px]">{status.toolkits.slice(0, 40).map((t) => <span key={t.slug} className="rounded-[6px] bg-[var(--om-fill-subtle)] px-[6px] py-[2px] text-[12px]">{t.name}{typeof t.tools === "number" ? ` · ${t.tools}` : ""}</span>)}{status.toolkits.length > 40 ? <span className="text-[12px]">+{status.toolkits.length - 40} more</span> : null}</div> : null}
    {status?.connections.length ? <p className="text-[12px] text-[var(--om-text-3)]">Connected accounts: {status.connections.map((c) => `${c.toolkit} (${c.status})`).join(", ")}</p> : null}
    {note ? <p className="text-[12px]" role="status">{note}</p> : null}
  </div>;
}

function GroupLabel({ children }: { children: ReactNode }) {
  return <p className="pb-[8px] pt-[12px] text-[13px] leading-[19.5px] text-[var(--om-text-3)]">{children}</p>;
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="py-[10px] text-[13px] leading-[18px] text-[var(--om-text-4)]">{children}</div>;
}

export default function ConnectorsTab() {
  const themeClass = useThemeClass();
  const { data, error, loading } = useConnectors();
  const [query, setQuery] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const [creating, setCreating] = useState<CustomMode | null>(null);
  const [selected, setSelected] = useState<ConnectorView | null>(null);

  const all = data?.connectors ?? [];
  const needle = query.trim().toLowerCase();
  const matches = (c: ConnectorView) => needle === "" || c.name.toLowerCase().includes(needle) || c.description.toLowerCase().includes(needle);
  const added = all.filter((c) => (c.connected || c.type !== "app") && matches(c));
  const available = all.filter((c) => !c.connected && c.type === "app" && matches(c));
  const showBrowse = browsing || needle !== "";

  return (
    <Pane title="Connectors">
      <div className="flex w-full items-center justify-between gap-[12px] pt-[24px]">
        <SearchField value={query} onChange={setQuery} placeholder="Search connectors" />
        <div className="flex shrink-0 items-center gap-[8px]">
          <Button aria-pressed={browsing} className={cn(browsing && "bg-[var(--om-fill)]")} onClick={() => setBrowsing((v) => !v)}>
            Browse Connectors
          </Button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger className="inline-flex h-[32px] min-w-[64px] shrink-0 cursor-pointer items-center justify-center gap-[4px] whitespace-nowrap rounded-[8px] px-[8px] text-[14px] font-medium leading-[18px] text-[var(--om-text-1)] outline outline-1 -outline-offset-1 outline-[var(--om-btn-border)] transition-colors hover:bg-[var(--om-fill-subtle)] hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--om-border-focus)] data-[state=open]:bg-[var(--om-fill-subtle)]">
              Create
              <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={4}
                className={cn(themeClass, "z-[120] min-w-[180px] rounded-[12px] border border-[var(--om-border-strong)] bg-[var(--om-surface)] p-[4px] font-sans text-[var(--om-text-1)] shadow-[0_8px_32px_rgba(0,0,0,0.32)]")}
              >
                <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setCreating("api")}>
                  Custom API
                </DropdownMenu.Item>
                <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setCreating("mcp")}>
                  Custom MCP server
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>

      {error && !data ? <Empty>{error}</Empty> : null}

      <GroupLabel>Composio</GroupLabel>
      <ComposioCard />

      <GroupLabel>Added</GroupLabel>
      {!data && loading ? (
        <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className={cn("h-[76px] animate-pulse rounded-[12px] border bg-[var(--om-fill-subtle)]", DIVIDER)} />
          ))}
        </div>
      ) : added.length > 0 ? (
        <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2">
          {added.map((c) => (
            <Card key={c.slug} connector={c} onOpen={() => setSelected(c)} />
          ))}
        </div>
      ) : (
        <Empty>{needle === "" ? "Nothing connected yet. Browse the catalog to link an app." : "No added connectors match your search."}</Empty>
      )}

      {showBrowse ? (
        <>
          <GroupLabel>Browse</GroupLabel>
          {available.length > 0 ? (
            <div className="grid grid-cols-1 gap-[12px] md:grid-cols-2">
              {available.map((c) => (
                <Card key={c.slug} connector={c} onOpen={() => setSelected(c)} />
              ))}
            </div>
          ) : (
            <Empty>{needle === "" ? "You have added every connector in the catalog." : "No connectors match your search."}</Empty>
          )}
        </>
      ) : null}

      {selected ? <ConnectorDialog connector={selected} onClose={() => setSelected(null)} /> : null}
      {creating ? <CustomConnectorDialog mode={creating} onClose={() => setCreating(null)} /> : null}
    </Pane>
  );
}
