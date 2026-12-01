// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * Composio as a first-party connector (server only).
 *
 * The user's Composio project API key is sealed with the same AES-256-GCM `seal`/`open` as every other saved secret and
 * is only ever sent to Composio's own backend. Lists come from Composio live: the catalogue and the connected accounts
 * are never hardcoded here, and a failed call is reported as that call's error rather than as invented data.
 *
 * REST API v3.1 (current version; `x-api-key` header) — https://docs.composio.dev/reference
 */
import { seal, open as unseal } from "@/lib/crypto";
import { getSettings, patchSettings } from "@/lib/db/settings";

const BASE = "https://backend.composio.dev/api/v3.1";
const TIMEOUT_MS = 15_000;
const SETTINGS_KEY = "composio";

export interface ComposioToolkit {
  slug: string;
  name: string;
  category?: string;
  tools?: number;
}

export interface ComposioConnection {
  id: string;
  toolkit: string;
  status: string;
}

export interface ComposioStatus {
  configured: boolean;
  verified: boolean;
  savedAt?: string;
  checkedAt?: string;
  toolkits: ComposioToolkit[];
  connections: ComposioConnection[];
  /** The live error, when Composio could not be reached or refused the key. */
  error?: string;
}

interface StoredComposio {
  keyEnc: string;
  savedAt: string;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

async function composioGet<T>(key: string, path: string): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, {
    headers: { "x-api-key": key, accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  });
  if (res.status === 401 || res.status === 403) throw new Error("Composio rejected this API key. Copy the project API key from composio.dev → Settings → Project Settings.");
  if (!res.ok) throw new Error(`Composio returned HTTP ${res.status}.`);
  return (await res.json()) as T;
}

/** Toolkit list, normalised from `{items:[{slug,name,meta}]}` (v3.1) and tolerating older shapes. */
export function normaliseToolkits(body: unknown): ComposioToolkit[] {
  const raw = Array.isArray(body) ? body : (obj(body).items ?? obj(body).data ?? []);
  if (!Array.isArray(raw)) return [];
  const out: ComposioToolkit[] = [];
  for (const entry of raw) {
    const t = obj(entry);
    const slug = str(t.slug) || str(t.key);
    if (!slug) continue;
    const meta = obj(t.meta);
    const categories = Array.isArray(meta.categories) ? meta.categories : [];
    const first = obj(categories[0]);
    const tools = Array.isArray(t.tools) ? t.tools.length : typeof t.tools_count === "number" ? t.tools_count : undefined;
    out.push({ slug, name: str(t.name) || slug, ...(str(first.name) || str(meta.category) ? { category: str(first.name) || str(meta.category) } : {}), ...(tools !== undefined ? { tools } : {}) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Connected accounts, normalised from `{items:[{id,toolkit:{slug},status}]}`. */
export function normaliseConnections(body: unknown): ComposioConnection[] {
  const raw = Array.isArray(body) ? body : (obj(body).items ?? obj(body).data ?? []);
  if (!Array.isArray(raw)) return [];
  const out: ComposioConnection[] = [];
  for (const entry of raw) {
    const c = obj(entry);
    const id = str(c.id) || str(c.nanoid);
    const toolkit = str(obj(c.toolkit).slug) || str(c.toolkit_slug) || str(c.app_name);
    if (!id) continue;
    out.push({ id, toolkit: toolkit || "unknown", status: str(c.status) || "unknown" });
  }
  return out;
}

async function readStored(userId: string): Promise<{ stored: StoredComposio | null; key: string | null }> {
  const settings = await getSettings(userId);
  const raw = obj(settings[SETTINGS_KEY]);
  const keyEnc = str(raw.keyEnc);
  if (!keyEnc) return { stored: null, key: null };
  try {
    return { stored: { keyEnc, savedAt: str(raw.savedAt) }, key: unseal(keyEnc) };
  } catch {
    return { stored: { keyEnc, savedAt: str(raw.savedAt) }, key: null };
  }
}

/** Live status: no key → configured:false; key → live toolkits + connections, with the real error if a call fails. */
export async function composioStatus(userId: string): Promise<ComposioStatus> {
  const { stored, key } = await readStored(userId);
  if (!stored) return { configured: false, verified: false, toolkits: [], connections: [] };
  if (!key) return { configured: true, verified: false, savedAt: stored.savedAt, toolkits: [], connections: [], error: "The saved Composio key cannot be opened with this database's encryption key. Add it again." };
  try {
    const [toolkits, connections] = await Promise.all([
      composioGet<unknown>(key, "toolkits?limit=200&sort_by=usage"),
      composioGet<unknown>(key, "connected_accounts?limit=100").catch(() => null),
    ]);
    return {
      configured: true,
      verified: true,
      savedAt: stored.savedAt,
      checkedAt: new Date().toISOString(),
      toolkits: normaliseToolkits(toolkits),
      connections: connections ? normaliseConnections(connections) : [],
      ...(connections ? {} : { error: "Toolkits loaded, but Composio did not return the connected accounts list." }),
    };
  } catch (error) {
    return { configured: true, verified: false, savedAt: stored.savedAt, checkedAt: new Date().toISOString(), toolkits: [], connections: [], error: error instanceof Error ? error.message : "Composio could not be reached." };
  }
}

/** Verify a key against Composio, then store it sealed. Throws with Composio's own refusal when it fails. */
export async function saveComposioKey(userId: string, apiKey: string): Promise<ComposioStatus> {
  await composioGet<unknown>(apiKey, "toolkits?limit=1");
  await patchSettings(userId, { [SETTINGS_KEY]: { keyEnc: seal(apiKey), savedAt: new Date().toISOString() } });
  return composioStatus(userId);
}

export async function clearComposioKey(userId: string): Promise<void> {
  await patchSettings(userId, { [SETTINGS_KEY]: null });
}

/** The stored key, for wiring the Composio MCP server (server side only; never returned by an API route). */
export async function composioKey(userId: string): Promise<string | null> {
  return (await readStored(userId)).key;
}

/** Composio's hosted MCP endpoint. It answers 401 without `Authorization: Bearer <project key>` (checked live). */
export const COMPOSIO_MCP_URL = "https://connect.composio.dev/mcp";
