// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * Live model lists. The provider is the source of truth; results are cached in the local DB with a timestamp.
 * A failed refresh returns the cached list plus the error and never throws, so the UI is never blocked.
 */
import { getSettings, patchSettings } from "@/lib/db/settings";
import { API_PROVIDERS, DEFAULT_BASE, validateBase, type ApiProvider } from "./endpoints";
import { cliModels, isCliProvider, type CliConfig } from "./cli";
import { FALLBACK_MODELS } from "./model-fallbacks";

export interface ModelEntry { id: string; name?: string; free?: boolean }
export interface ModelList {
  provider: string;
  models: ModelEntry[];
  fetchedAt: number | null;
  source: "live" | "cache" | "fallback";
  error?: string;
}
export interface FetchInput { provider: string; baseUrl?: string; apiKey?: string; cli?: CliConfig; timeoutMs?: number }

export const MODEL_TTL_MS = 24 * 3600 * 1000;
const NON_CHAT = /(embed|whisper|tts|dall-e|image|moderation|audio|realtime|transcribe|speech|rerank|vision-preview|imagen|veo|aqa)/i;

async function getJson(url: string, headers: Record<string, string>, ms: number): Promise<unknown> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(ms), redirect: "error" });
  if (res.status === 401 || res.status === 403) throw new Error("The provider rejected the API key.");
  if (!res.ok) throw new Error(`The provider returned HTTP ${res.status}.`);
  return res.json();
}

/** Ask the provider for its current models (no cache). */
export async function fetchLiveModels(input: FetchInput): Promise<ModelEntry[]> {
  const { provider, apiKey } = input;
  const ms = input.timeoutMs ?? 8000;
  if (isCliProvider(provider)) return (await cliModels(provider, input.cli)).map((id) => ({ id }));
  if (!(API_PROVIDERS as string[]).includes(provider)) return [];
  const p = provider as ApiProvider;
  validateBase(input.baseUrl, p);
  const base = (input.baseUrl || DEFAULT_BASE[p]).replace(/\/$/, "");
  const bearer: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  switch (p) {
    case "ollama": {
      try {
        const j = await getJson(`${base.replace(/\/v1$/, "")}/api/tags`, {}, ms) as { models?: { name: string }[] };
        return (j.models ?? []).map((m) => ({ id: m.name }));
      } catch {
        const j = await getJson(`${base}/models`, {}, ms) as { data?: { id: string }[] };
        return (j.data ?? []).map((m) => ({ id: m.id }));
      }
    }
    case "lmstudio": {
      const j = await getJson(`${base}/models`, bearer, ms) as { data?: { id: string }[] };
      return (j.data ?? []).map((m) => ({ id: m.id }));
    }
    case "openai": {
      if (!apiKey) throw new Error("Add an API key to load OpenAI models.");
      const j = await getJson(`${base}/models`, bearer, ms) as { data?: { id: string }[] };
      return (j.data ?? []).map((m) => m.id).filter((id) => /^(gpt|o\d|chatgpt)/i.test(id) && !NON_CHAT.test(id)).sort().map((id) => ({ id }));
    }
    case "anthropic": {
      if (!apiKey) throw new Error("Add an API key to load Anthropic models.");
      const j = await getJson(`${base}/models?limit=1000`, { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }, ms) as { data?: { id: string; display_name?: string }[] };
      return (j.data ?? []).map((m) => ({ id: m.id, name: m.display_name }));
    }
    case "gemini": {
      if (!apiKey) throw new Error("Add an API key to load Gemini models (free key from AI Studio).");
      const root = base.replace(/\/openai$/, "");
      const j = await getJson(`${root}/models?pageSize=1000`, { "x-goog-api-key": apiKey }, ms) as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] };
      return (j.models ?? []).filter((m) => m.supportedGenerationMethods?.includes("generateContent") && !NON_CHAT.test(m.name)).map((m) => ({ id: m.name.replace(/^models\//, ""), name: m.displayName }));
    }
    case "openrouter": {
      const j = await getJson(`${base}/models`, bearer, ms) as { data?: { id: string; name?: string; pricing?: { prompt?: string; completion?: string } }[] };
      return (j.data ?? []).map((m) => ({ id: m.id, name: m.name, free: Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0 }))
        .sort((a, b) => Number(b.free) - Number(a.free) || a.id.localeCompare(b.id));
    }
  }
}

type Cache = Record<string, { models: ModelEntry[]; fetchedAt: number }>;
const cacheKey = (provider: string, baseUrl?: string) => `${provider}|${baseUrl ?? ""}`;
async function readCache(): Promise<Cache> { return ((await getSettings("local-user")).modelCache ?? {}) as Cache; }
async function writeCache(key: string, entry: Cache[string]): Promise<void> { await patchSettings("local-user", { modelCache: { [key]: entry } }); }

/**
 * Cached list; refreshes when `refresh` is set or the cache is older than a day. On failure: cached list + error,
 * else the built-in fallback (clearly marked), never an exception.
 */
export async function getModels(input: FetchInput & { refresh?: boolean; now?: number }): Promise<ModelList> {
  const now = input.now ?? Date.now();
  const key = cacheKey(input.provider, input.baseUrl);
  // A cached empty list (written by older builds) is not a model list; fetch again instead of serving it.
  const stored = (await readCache())[key];
  const cached = stored && stored.models.length ? stored : undefined;
  if (cached && !input.refresh && now - cached.fetchedAt < MODEL_TTL_MS) return { provider: input.provider, models: cached.models, fetchedAt: cached.fetchedAt, source: "cache" };
  try {
    const models = await fetchLiveModels(input);
    // An empty answer is never cached or reported as "live": a signed-out CLI or an empty provider is not a model list.
    if (!models.length) throw new Error("The provider returned no models.");
    await writeCache(key, { models, fetchedAt: now });
    return { provider: input.provider, models, fetchedAt: now, source: "live" };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Could not load models.";
    if (cached) return { provider: input.provider, models: cached.models, fetchedAt: cached.fetchedAt, source: "cache", error };
    return { provider: input.provider, models: (FALLBACK_MODELS[input.provider] ?? []).map((id) => ({ id })), fetchedAt: null, source: "fallback", error };
  }
}

/** The model to use instead of a saved one that no longer exists: first live entry (free ones last for paid providers). */
export function pickDefault(provider: string, models: ModelEntry[]): string | undefined {
  if (!models.length) return undefined;
  if (provider === "claude-code") return models.find((m) => m.id === "sonnet")?.id ?? models[0].id;
  if (provider === "openrouter") return (models.find((m) => m.free) ?? models[0]).id;
  return models[0].id;
}

export interface ModelCheck { available: boolean; fallback?: string; notice?: string }
/** Compare a saved model with the (cached) live list. Unknown list => assume available. */
export function checkSavedModel(provider: string, model: string, list: ModelList): ModelCheck {
  if (list.source === "fallback" || !list.models.length || list.models.some((m) => m.id === model)) return { available: true };
  const fallback = pickDefault(provider, list.models);
  return { available: false, fallback, notice: `Model "${model}" is no longer available from ${provider}.${fallback ? ` Using "${fallback}" instead.` : ""}` };
}

/** Cache-only check used when a run starts (no network, never blocks). */
export async function resolveModelForRun(provider: string, model: string, baseUrl?: string): Promise<{ model: string; notice?: string }> {
  const cached = (await readCache())[cacheKey(provider, baseUrl)];
  if (!cached) return { model };
  const check = checkSavedModel(provider, model, { provider, models: cached.models, fetchedAt: cached.fetchedAt, source: "cache" });
  return check.available || !check.fallback ? { model } : { model: check.fallback, notice: check.notice };
}

declare global { var __smModelTimer: ReturnType<typeof setInterval> | undefined }
/** Refresh the ACTIVE provider's list at start and then daily. Keys are only ever sent to the provider they belong to. */
export function startModelRefresh(active: () => Promise<{ provider: string; baseUrl?: string; apiKey?: string; cli?: CliConfig } | null>): void {
  if (globalThis.__smModelTimer) return;
  const tick = async () => { const c = await active().catch(() => null); if (c && c.provider !== "none") await getModels({ ...c, refresh: true }).catch(() => undefined); };
  void tick();
  globalThis.__smModelTimer = setInterval(() => void tick(), MODEL_TTL_MS);
  globalThis.__smModelTimer.unref?.();
}
