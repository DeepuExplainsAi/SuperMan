// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/** Provider endpoints and the host allowlist: a model base URL is either loopback or the provider's official HTTPS host. */
export type ApiProvider = "ollama" | "lmstudio" | "openai" | "anthropic" | "gemini" | "openrouter";
export const API_PROVIDERS: ApiProvider[] = ["ollama", "lmstudio", "openai", "anthropic", "gemini", "openrouter"];

export const DEFAULT_BASE: Record<ApiProvider, string> = {
  ollama: "http://127.0.0.1:11434/v1",
  lmstudio: "http://127.0.0.1:1234/v1",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  openrouter: "https://openrouter.ai/api/v1",
};
const OFFICIAL_HOST: Partial<Record<string, string>> = { openai: "api.openai.com", anthropic: "api.anthropic.com", gemini: "generativelanguage.googleapis.com", openrouter: "openrouter.ai" };

export function validateBase(url: string | undefined, provider: string): void {
  if (!url) return;
  const parsed = new URL(url);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname);
  if (parsed.username || parsed.password || parsed.search || parsed.hash || (!local && (parsed.protocol !== "https:" || OFFICIAL_HOST[provider] !== parsed.hostname))) throw new Error("Use a loopback model server or the provider's official HTTPS endpoint.");
  if (local && !["http:", "https:"].includes(parsed.protocol)) throw new Error("Invalid local server protocol");
}

/** Presets shown in the UI: free options first. */
export const PRESETS: Record<ApiProvider, { label: string; free: boolean; keyUrl?: string; note?: string; needsKey: boolean }> = {
  ollama: { label: "Ollama (local, offline)", free: true, needsKey: false },
  lmstudio: { label: "LM Studio / vLLM / llama.cpp (local, offline)", free: true, needsKey: false },
  gemini: { label: "Gemini API", free: true, needsKey: true, keyUrl: "https://aistudio.google.com/apikey", note: "A free tier exists with strict rate limits; prompts may be used by Google on the free tier." },
  openrouter: { label: "OpenRouter", free: true, needsKey: true, keyUrl: "https://openrouter.ai/keys", note: "Models marked Free cost nothing but are heavily rate-limited." },
  openai: { label: "OpenAI API", free: false, needsKey: true, keyUrl: "https://platform.openai.com/api-keys" },
  anthropic: { label: "Anthropic API", free: false, needsKey: true, keyUrl: "https://console.anthropic.com/settings/keys" },
};
