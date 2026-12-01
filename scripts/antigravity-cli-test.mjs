#!/usr/bin/env node
// Antigravity CLI provider, with a FAKE `agy` executable: no login, no network, no Google account.
// Covers: detection (login only visible through `agy models`), the -p= prompt form, --effort, --mode, and the
// stderr-only failure that the real CLI reports with exit code 0 (verified against agy 1.5.20).
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, chmod, readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const win = process.platform === 'win32';
const root = await mkdtemp(join(tmpdir(), 'sm-agy-'));
Object.assign(process.env, { SUPERMAN_LOCAL_MODE: '1', SUPERMAN_APP_DATA: join(root, 'data'), SUPERMAN_WORKSPACE: join(root, 'ws'), NODE_ENV: 'test' });
const cli = await import('../src/lib/local/providers/cli.ts');

const fake = String.raw`
const fs = require('fs'), path = require('path');
const a = process.argv.slice(2), dir = __dirname;
if (a[0] === '--version') { console.log('1.5.20-fake'); process.exit(0); }
if (a[0] === 'models') {
  if (fs.existsSync(path.join(dir, '.loggedout'))) { console.log('Fetching available models...'); console.error('Error: Please sign in to view available models. Launch the CLI without arguments to sign in.'); process.exit(0); }
  console.log('gemini-4-pro\nclaude-sonnet-4-5'); process.exit(0);
}
const p = (a.find((x) => x.startsWith('-p=')) || '').slice(3);
fs.writeFileSync(path.join(dir, 'argv.json'), JSON.stringify({ a }));
if (fs.existsSync(path.join(dir, '.loggedout')) || p.includes('NOLOGIN')) { console.error("Error: authentication required. Run 'agy' to log in, then retry."); process.exit(0); }
console.log('hello from agy: ' + p);`;

const dir = join(root, 'agy');
await mkdir(dir, { recursive: true });
await writeFile(join(dir, 'fake.js'), fake);
const file = join(dir, win ? 'agy.cmd' : 'agy');
await writeFile(file, win ? `@echo off\r\n"${process.execPath}" "%~dp0fake.js" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake.js" "$@"\n`);
if (!win) await chmod(file, 0o755);
const run = async (prompt, cfg = {}) => {
  const events = [];
  const p = cli.runCli({ id: 'antigravity', cfg: { command: file, ...cfg }, prompt, cwd: root, readOnly: false, signal: new AbortController().signal, emit: (event, data) => events.push({ event, data }) });
  return { p, events };
};
try {
  const status = await cli.detectCli('antigravity', { command: file });
  assert.equal(status.version, '1.5.20-fake');
  assert.equal(status.state, 'ready');
  assert.deepEqual(status.efforts, ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.equal(status.canInstall, false, 'Antigravity is not an npm package: the card shows the official install commands');
  assert.match(status.installHint, /antigravity\.google\/cli\/install\.sh/);
  assert.equal(status.downloadUrl, 'https://antigravity.google/download');

  let r = await run('STREAMX', { effort: 'xhigh' });
  assert.equal((await r.p).trim(), 'hello from agy: STREAMX');
  const argv = JSON.parse(await readFile(join(dir, 'argv.json'), 'utf8'));
  assert(argv.a.includes('-p=STREAMX'), `prompt is -p=<prompt>: ${argv.a.join(' ')}`);
  assert(argv.a.includes('--effort') && argv.a.includes('xhigh'));
  assert(argv.a.includes('--mode') && argv.a.includes('plan'), 'safe mode maps to --mode plan');
  assert.deepEqual(await cli.cliModels('antigravity', { command: file }), ['gemini-4-pro', 'claude-sonnet-4-5']);

  r = await run('NOLOGIN');
  // Exit code 0 + stderr must still fail, and the shared classifier turns it into the login hint.
  await assert.rejects(r.p, (e) => e.code === 'not_logged_in' && /not logged in/i.test(e.message));

  await writeFile(join(dir, '.loggedout'), '');
  assert.equal((await cli.detectCli('antigravity', { command: file })).state, 'not-logged-in');
  await assert.rejects(cli.cliModels('antigravity', { command: file }), /Sign in/);

  // Gemini CLI's retirement notice points at Antigravity, the successor Google documents.
  assert.equal(cli.CLI_DEFS['gemini-cli'].notice.successor, 'antigravity');
  assert.match(cli.CLI_DEFS['gemini-cli'].notice.text, /18 June 2026/);
  console.log('PASS antigravity: detect via `agy models`, -p= prompt, --effort/--mode, models, stderr-only failure, gemini notice');
} finally {
  cli.killAllCli();
  await rm(root, { recursive: true, force: true }).catch(() => {});
}
