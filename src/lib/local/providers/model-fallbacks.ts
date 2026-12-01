// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * The ONLY hardcoded model names. They are shown, clearly marked "built-in fallback", only when a live list cannot be
 * fetched and nothing is cached. Aliases are resolved by each CLI itself, so they do not go stale.
 */
export const FALLBACK_MODELS: Record<string, string[]> = {
  "claude-code": ["sonnet", "opus", "haiku"],
  codex: [],
  antigravity: [],
  "gemini-cli": ["auto"],
  openai: [],
  anthropic: [],
  gemini: [],
  openrouter: [],
  ollama: [],
  lmstudio: [],
  "custom-cli": [],
};

/** Default model per API provider before the user picks one (resolved live; empty means "first live model"). */
export const DEFAULT_MODEL_HINT: Record<string, string> = {};
