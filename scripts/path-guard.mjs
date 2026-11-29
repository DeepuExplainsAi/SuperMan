#!/usr/bin/env node
// Fails on Linux-only / hard-coded paths in src/ and electron/ outside scripts/path-allowlist.txt.
// Allowlist lines: a file path or a `dir/**` glob. Goal: shrink it to `src/lib/legacy-cloud/**` only.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
const PATTERN = /\/root\b|\/tmp\/|stat -c|base64 -w|readlink -f|xdotool/;
const allow = readFileSync(new URL('./path-allowlist.txt', import.meta.url), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const allowed = (f) => allow.some((a) => (a.endsWith('/**') ? f.startsWith(a.slice(0, -2)) : f === a));
const files = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? files(p) : /\.(m?[jt]sx?|cjs)$/.test(n) ? [p] : []; });
const bad = [];
for (const d of ['src', 'electron']) for (const f of files(d)) {
  const rel = relative('.', f).split(sep).join('/');
  if (allowed(rel)) continue;
  readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (PATTERN.test(l)) bad.push(`${rel}:${i + 1}: ${l.trim().slice(0, 120)}`); });
}
if (bad.length) { console.error(`path-guard: ${bad.length} forbidden reference(s)\n${bad.join('\n')}`); process.exit(1); }
console.log('path-guard: ok');
