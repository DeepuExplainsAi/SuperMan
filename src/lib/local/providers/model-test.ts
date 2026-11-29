// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/** One tiny call to prove a provider/model/key works before it is saved. Errors are readable and never contain the key. */
import { workspaceDir } from "../paths";
import { DEFAULT_BASE, validateBase, type ApiProvider } from "./endpoints";
import { isCliProvider, testCli, type CliConfig } from "./cli";

export interface TestInput { provider: string; model: string; baseUrl?: string; apiKey?: string; cli?: CliConfig }

async function providerMessage(res: Response): Promise<string> {
  try {
    const j = await res.json() as { error?: { message?: string } | string; message?: string };
    const m = typeof j.error === "string" ? j.error : j.error?.message ?? j.message;
    return m ? `: ${m.slice(0, 300)}` : "";
  } catch { return ""; }
}

export async function testModel(input: TestInput): Promise<void> {
  const { provider, model } = input;
  if (isCliProvider(provider)) { await testCli(provider, input.cli, model && model !== "local" ? model : undefined, workspaceDir()); return; }
  const p = provider as ApiProvider;
  validateBase(input.baseUrl, p);
  const base = (input.baseUrl || DEFAULT_BASE[p]).replace(/\/$/, "");
  const signal = AbortSignal.timeout(30_000);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  let url = `${base}/chat/completions`;
  let body: Record<string, unknown> = { model, messages: [{ role: "user", content: "Reply with: ok" }], [p === "openai" ? "max_completion_tokens" : "max_tokens"]: 16 };
  if (p === "anthropic") {
    url = `${base}/messages`;
    headers["x-api-key"] = input.apiKey ?? ""; headers["anthropic-version"] = "2023-06-01";
    body = { model, max_tokens: 16, messages: [{ role: "user", content: "Reply with: ok" }] };
  } else if (input.apiKey) headers.Authorization = `Bearer ${input.apiKey}`;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal, redirect: "error" }).catch((e: Error) => {
    throw new Error(e.name === "TimeoutError" ? "The provider did not answer in 30 seconds." : `Could not reach the provider (${e.message}).`);
  });
  if (res.status === 401 || res.status === 403) throw new Error("The provider rejected the API key.");
  if (res.status === 404) throw new Error(`The provider does not know the model "${model}"${await providerMessage(res)}`);
  if (res.status === 429) throw new Error("Rate limited by the provider (free tiers have strict limits). Try again shortly.");
  if (!res.ok) throw new Error(`The provider returned HTTP ${res.status}${await providerMessage(res)}`);
}
