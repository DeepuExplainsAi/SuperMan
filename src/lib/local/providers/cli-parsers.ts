// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * Maps the headless output of each subscription CLI to this app's run events.
 * Formats verified against the CLIs' own `--help` / real output (Claude Code 2.1, Codex 0.172, Gemini CLI 0.71).
 */
export interface Draft {
  event: "message.delta" | "reasoning.delta" | "tool.started" | "tool.completed";
  data: Record<string, unknown>;
}
export interface ParseState {
  /** Text deltas were streamed for the current assistant message (so the final block is not repeated). */
  streamed: boolean;
  final?: string;
  error?: string;
  done?: boolean;
  tools: Map<string, string>;
}
export const newParseState = (): ParseState => ({ streamed: false, tools: new Map() });
export type Dialect = "claude" | "codex" | "gemini";
type Obj = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const clip = (s: string, n = 200_000): string => (s.length > n ? `${s.slice(0, n)}\n…[truncated ${s.length - n} chars]` : s);
const preview = (v: unknown): string => clip(typeof v === "string" ? v : JSON.stringify(v ?? {}), 2000);
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c) => str(obj(c).text)).filter(Boolean).join("\n");
  return "";
}
function tool(state: ParseState, id: string, name: string, input: unknown): Draft {
  state.tools.set(id, name);
  return { event: "tool.started", data: { tool: name, tool_call_id: id, preview: preview(input), input: obj(input) } };
}
function toolDone(state: ParseState, id: string, output: string, ok: boolean): Draft {
  return { event: "tool.completed", data: { tool: state.tools.get(id) ?? "tool", tool_call_id: id, preview: clip(output, 4000), output: clip(output), ok, error: !ok } };
}

export function parseClaude(m: Obj, s: ParseState): Draft[] {
  const out: Draft[] = [];
  switch (m.type) {
    case "stream_event": {
      const e = obj(m.event);
      if (e.type === "message_start") s.streamed = false;
      if (e.type === "content_block_delta") {
        const d = obj(e.delta);
        if (d.type === "text_delta" && str(d.text)) { s.streamed = true; out.push({ event: "message.delta", data: { delta: str(d.text) } }); }
        else if (d.type === "thinking_delta" && str(d.thinking)) out.push({ event: "reasoning.delta", data: { text: str(d.thinking) } });
      }
      break;
    }
    case "assistant":
      for (const b of obj(m.message).content as unknown[] ?? []) {
        const block = obj(b);
        if (block.type === "text" && !s.streamed && str(block.text)) out.push({ event: "message.delta", data: { delta: str(block.text) } });
        else if (block.type === "tool_use") out.push(tool(s, str(block.id), str(block.name), block.input));
      }
      s.streamed = false;
      break;
    case "user":
      for (const b of obj(m.message).content as unknown[] ?? []) {
        const block = obj(b);
        if (block.type === "tool_result") out.push(toolDone(s, str(block.tool_use_id), textOf(block.content), block.is_error !== true));
      }
      break;
    case "result":
      s.done = true;
      if (m.is_error === true || (str(m.subtype) && m.subtype !== "success")) s.error = str(m.result) || str(m.subtype) || "Claude Code failed";
      else s.final = str(m.result);
      break;
  }
  return out;
}

export function parseCodex(m: Obj, s: ParseState): Draft[] {
  const out: Draft[] = [];
  const item = obj(m.item);
  const id = str(item.id);
  switch (m.type) {
    case "item.started":
    case "item.completed": {
      const started = m.type === "item.started";
      const t = str(item.type);
      if (t === "agent_message" && !started) out.push({ event: "message.delta", data: { delta: str(item.text) } });
      else if (t === "reasoning" && !started && str(item.text)) out.push({ event: "reasoning.delta", data: { text: str(item.text) } });
      else if (t === "command_execution") {
        if (started) out.push(tool(s, id, "shell", { command: str(item.command) }));
        else out.push(toolDone(s, id, str(item.aggregated_output), item.exit_code === 0 || item.status === "completed"));
      } else if (t === "file_change") {
        if (started) out.push(tool(s, id, "file_edit", { changes: item.changes }));
        else out.push(toolDone(s, id, preview(item.changes), item.status !== "failed"));
      } else if (t === "mcp_tool_call") {
        if (started) out.push(tool(s, id, `mcp:${str(item.server)}/${str(item.tool)}`, item.arguments));
        else out.push(toolDone(s, id, preview(item.result ?? item.error), item.status !== "failed"));
      } else if (t === "web_search") {
        if (started) out.push(tool(s, id, "web_search", { query: str(item.query) }));
        else out.push(toolDone(s, id, str(item.query), true));
      }
      break;
    }
    case "turn.completed": s.done = true; break;
    case "turn.failed": s.done = true; s.error = str(obj(m.error).message) || "Codex failed"; break;
    case "error": if (!/^Reconnecting/i.test(str(m.message))) s.error = str(m.message); break;
  }
  return out;
}

export function parseGemini(m: Obj, s: ParseState): Draft[] {
  const out: Draft[] = [];
  switch (m.type) {
    case "message":
      if (m.role === "assistant" && str(m.content)) out.push({ event: "message.delta", data: { delta: str(m.content) } });
      break;
    case "tool_use": out.push(tool(s, str(m.tool_id), str(m.tool_name), m.parameters)); break;
    case "tool_result": out.push(toolDone(s, str(m.tool_id), str(m.output) || str(obj(m.error).message), m.status === "success")); break;
    case "error": if (m.severity !== "warning") s.error = str(m.message); break;
    case "result": s.done = true; if (m.status && m.status !== "success") s.error ||= str(obj(m.error).message) || "Gemini CLI failed"; break;
  }
  return out;
}

const PARSERS: Record<Dialect, (m: Obj, s: ParseState) => Draft[]> = { claude: parseClaude, codex: parseCodex, gemini: parseGemini };
export function parseJsonLine(dialect: Dialect, line: string, s: ParseState): Draft[] {
  let m: unknown;
  try { m = JSON.parse(line); } catch { return []; }
  return m && typeof m === "object" ? PARSERS[dialect](m as Obj, s) : [];
}

/** Custom CLI, JSON-lines: use a known dialect's events when they match, else the first string among common fields. */
export function parseGenericLine(line: string, s: ParseState): Draft[] {
  let m: unknown;
  try { m = JSON.parse(line); } catch { return line.trim() ? [{ event: "message.delta", data: { delta: `${line}\n` } }] : []; }
  const o = obj(m);
  for (const d of ["claude", "codex", "gemini"] as const) {
    const r = PARSERS[d](o, s);
    if (r.length || s.done || s.error) return r;
  }
  for (const k of ["delta", "text", "content", "message", "result", "output"]) if (str(o[k])) return [{ event: "message.delta", data: { delta: str(o[k]) } }];
  return [];
}

/** User-facing reason when a CLI fails without a structured error. */
export function classifyFailure(text: string): { code: "not_logged_in" | "failed"; message: string } {
  if (/not logged in|please (run )?\/?login|log ?in required|authenticat|unauthori[sz]ed|401|set an auth method|api key/i.test(text))
    return { code: "not_logged_in", message: "The CLI is not logged in. Open Settings → AI Models & Providers → Subscriptions and press Login." };
  return { code: "failed", message: text.trim().slice(-1500) || "The CLI exited with an error." };
}
