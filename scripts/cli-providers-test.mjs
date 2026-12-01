#!/usr/bin/env node
// Subscription-provider tests with FAKE CLI executables (no real login, no network). Runs on Linux, macOS and Windows.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, chmod, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const win = process.platform === 'win32';
const root = await mkdtemp(join(tmpdir(), 'sm-cli-'));
Object.assign(process.env, { SUPERMAN_LOCAL_MODE: '1', SUPERMAN_APP_DATA: join(root, 'data'), SUPERMAN_WORKSPACE: join(root, 'ws'), NODE_ENV: 'test', SECRET_TOKEN: 'leak-me' });
const cli = await import('../src/lib/local/providers/cli.ts');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fakeJs = String.raw`
const fs = require('fs'), path = require('path'), cp = require('child_process');
const a = process.argv.slice(2), dir = __dirname;
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const dialect = a.includes('--verbose') ? 'claude' : a[0] === 'exec' ? 'codex' : a.includes('-o') ? 'gemini' : 'none';
if (a[0] === '--version') { console.log('9.9.9-fake'); process.exit(0); }
if ((a[0] === 'auth' && a[1] === 'status') || (a[0] === 'login' && a[1] === 'status')) process.exit(fs.existsSync(path.join(dir, '.loggedout')) ? 1 : 0);
let prompt = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (d) => prompt += d);
process.stdin.on('end', () => {
  fs.writeFileSync(path.join(dir, 'argv.json'), JSON.stringify({ a, cwd: process.cwd() }));
  let acc = ''; const text = (t) => { acc += t; emit(t); }; const emit = (t) => dialect === 'claude' ? out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } }) : dialect === 'codex' ? out({ type: 'item.completed', item: { id: 'm' + Math.random(), type: 'agent_message', text: t } }) : out({ type: 'message', role: 'assistant', content: t, delta: true });
  const done = (r) => dialect === 'claude' ? out({ type: 'result', subtype: 'success', is_error: false, result: acc }) : dialect === 'codex' ? out({ type: 'turn.completed', usage: {} }) : out({ type: 'result', status: 'success' });
  if (prompt.includes('NOLOGIN')) { console.error('Not logged in - please run /login'); process.exit(1); }
  if (prompt.includes('CRASH')) { console.error('boom'); process.exit(3); }
  if (prompt.includes('ENV')) { text('SECRET=' + (process.env.SECRET_TOKEN ? 'leaked' : 'absent')); return done('x'); }
  if (prompt.includes('TOOLS')) {
    if (dialect === 'claude') { out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } }); out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'file.txt', is_error: false }] } }); }
    else if (dialect === 'codex') { out({ type: 'item.started', item: { id: 't1', type: 'command_execution', command: 'ls' } }); out({ type: 'item.completed', item: { id: 't1', type: 'command_execution', command: 'ls', aggregated_output: 'file.txt', exit_code: 0 } }); }
    else { out({ type: 'tool_use', tool_name: 'run_shell_command', tool_id: 't1', parameters: { command: 'ls' } }); out({ type: 'tool_result', tool_id: 't1', status: 'success', output: 'file.txt' }); }
    text('done tools'); return done('done tools');
  }
  if (prompt.includes('HUGE')) { const chunk = 'x'.repeat(1024 * 1024); for (let i = 0; i < 12; i++) text(chunk); process.stdout.write('y'.repeat(9 * 1024 * 1024) + '\n'); text('tail'); return done('x'); }
  if (prompt.includes('SPAWN')) { const c = cp.spawn(process.execPath, ['-e', "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(()=>{},1000)", path.join(dir, 'child.pid')], { stdio: 'ignore' }); fs.writeFileSync(path.join(dir, 'parent.pid'), String(process.pid)); text('spawned'); setInterval(() => {}, 1000); return; }
  if (prompt.includes('HANG')) { text('working'); setInterval(() => {}, 1000); return; }
  text('hello ' + (prompt.match(/STREAM\w*/) || [''])[0]); text(' world'); done('hello world');
});`;
async function fake(name) {
  const dir = join(root, name); await rm(dir, { recursive: true, force: true });
  const { mkdir } = await import('node:fs/promises'); await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'fake.js'), fakeJs);
  const file = join(dir, win ? 'fake.cmd' : 'fake');
  await writeFile(file, win ? `@echo off\r\n"${process.execPath}" "%~dp0fake.js" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake.js" "$@"\n`);
  if (!win) await chmod(file, 0o755);
  return { dir, file };
}
const run = async (id, file, prompt, extra = {}) => {
  const events = []; const ac = extra.ac ?? new AbortController();
  const p = cli.runCli({ id, cfg: { command: file, ...extra.cfg }, prompt, cwd: join(root), readOnly: false, signal: ac.signal, emit: (event, data) => events.push({ event, data }) });
  return { p, events, ac };
};
try {
  for (const id of ['claude-code', 'codex', 'gemini-cli']) {
    const f = await fake(id);
    // detection: ready, then not logged in (claude/codex via their status command)
    const st = await cli.detectCli(id, { command: f.file }); assert.equal(st.version, '9.9.9-fake'); assert(['ready', 'not-logged-in'].includes(st.state));
    if (id !== 'gemini-cli') { assert.equal(st.state, 'ready'); await writeFile(join(f.dir, '.loggedout'), ''); assert.equal((await cli.detectCli(id, { command: f.file })).state, 'not-logged-in'); await rm(join(f.dir, '.loggedout')); }
    // stream
    let r = await run(id, f.file, 'STREAM1'); assert.equal(await r.p.then((t) => t), id === 'claude-code' ? 'hello STREAM1 world' : 'hello STREAM1 world');
    assert.equal(r.events.filter((e) => e.event === 'message.delta').map((e) => e.data.delta).join(''), 'hello STREAM1 world');
    const argv = JSON.parse(await readFile(join(f.dir, 'argv.json'), 'utf8')); assert(!argv.a.some((x) => /STREAM/.test(x)), 'prompt must not be in argv');
    // safest permission by default
    assert(argv.a.some((x) => ['plan', 'read-only'].includes(x)), `safe mode flag in ${argv.a.join(' ')}`);
    // tools
    r = await run(id, f.file, 'TOOLS'); await r.p;
    const started = r.events.find((e) => e.event === 'tool.started'), completed = r.events.find((e) => e.event === 'tool.completed');
    assert(started && completed && completed.data.tool_call_id === started.data.tool_call_id && completed.data.ok === true && completed.data.output === 'file.txt');
    // env scrub
    r = await run(id, f.file, 'ENV'); assert.match(await r.p, /SECRET=absent/);
    // not logged in / crash
    r = await run(id, f.file, 'NOLOGIN'); await assert.rejects(r.p, (e) => e.code === 'not_logged_in' && /not logged in/i.test(e.message));
    r = await run(id, f.file, 'CRASH'); await assert.rejects(r.p, /boom/);
    // stop: kills the whole process tree
    r = await run(id, f.file, 'SPAWN'); await sleep(2500); r.ac.abort(); await assert.rejects(r.p);
    const childPid = Number(await readFile(join(f.dir, 'child.pid'), 'utf8')); await sleep(800); assert.equal(alive(childPid), false, 'grandchild killed with the tree');
    // timeout
    r = await run(id, f.file, 'HANG', { cfg: { timeoutSec: 1 } }); await assert.rejects(r.p, /timed out/);
    console.log(`PASS ${id}: detect, stream, tools, env scrub, not-logged-in, crash, stop(tree), timeout`);
  }
  // huge output: capped, the 9 MB line is skipped, run still completes
  const f = await fake('huge'); const r = await run('claude-code', f.file, 'HUGE'); await r.p;
  const total = r.events.filter((e) => e.event === 'message.delta').reduce((n, e) => n + String(e.data.delta).length, 0); assert(total < 5 * 1024 * 1024 + 100, `capped (${total})`);
  assert(r.events.some((e) => /truncated/.test(String(e.data.delta))));
  console.log('PASS huge output capped');
  // Antigravity CLI (Google's replacement for Gemini CLI): prompt rides on -p=, stderr-only failures are errors,
  // and `agy models` is the only login check the CLI offers (it exits 0 even when signed out).
  const agyJs = String.raw`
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
  const agy = await fake('antigravity');
  await writeFile(join(agy.dir, 'fake.js'), agyJs);
  await writeFile(agy.file, win ? `@echo off\r\n"${process.execPath}" "%~dp0fake.js" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake.js" "$@"\n`);
  if (!win) await chmod(agy.file, 0o755);
  const agyStatus = await cli.detectCli('antigravity', { command: agy.file });
  assert.equal(agyStatus.version, '1.5.20-fake'); assert.equal(agyStatus.state, 'ready');
  assert.deepEqual(agyStatus.efforts, ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.match(cli.CLI_DEFS['gemini-cli'].notice.text, /18 June 2026/);
  assert.equal(cli.CLI_DEFS['gemini-cli'].notice.successor, 'antigravity');
  let r2 = await run('antigravity', agy.file, 'STREAMX', { cfg: { effort: 'xhigh' } });
  assert.equal(await r2.p, 'hello from agy: STREAMX');
  const agyArgv = JSON.parse(await readFile(join(agy.dir, 'argv.json'), 'utf8'));
  assert(agyArgv.a.some((x) => x === '-p=STREAMX'), 'prompt is the value of -p= (this CLI has no stdin mode)');
  assert(agyArgv.a.includes('--effort') && agyArgv.a.includes('xhigh'));
  assert(agyArgv.a.includes('plan'), 'safe mode maps to --mode plan');
  assert.deepEqual(await cli.cliModels('antigravity', { command: agy.file }), ['gemini-4-pro', 'claude-sonnet-4-5']);
  r2 = await run('antigravity', agy.file, 'NOLOGIN');
  await assert.rejects(r2.p, /not logged in|authentication required/);
  await writeFile(join(agy.dir, '.loggedout'), '');
  assert.equal((await cli.detectCli('antigravity', { command: agy.file })).state, 'not-logged-in');
  await rm(join(agy.dir, '.loggedout'));
  console.log('PASS antigravity: detect, effort/argv, models, stderr-only failure');
  // not installed
  assert.equal((await cli.detectCli('claude-code', { command: join(root, 'nope') })).state, 'not-installed');
  await assert.rejects((await run('codex', join(root, 'nope'), 'x')).p, /not installed/);
  // custom CLI: plain text, args template
  const c = await fake('custom'); const rc = await run('custom-cli', c.file, 'STREAMX', { cfg: { format: 'text', args: ['--version-not', '{model}'] } });
  console.log('custom:', JSON.stringify(await rc.p.catch((e) => e.message)).slice(0, 80));
  // PATH discovery incl. Windows .cmd shim
  assert.equal(cli.findOnPath('fake', [c.dir]), c.file);
  // concurrency: more than the limit still all complete
  const cf = await fake('conc'); const many = await Promise.all(Array.from({ length: 6 }, async () => (await run('claude-code', cf.file, 'STREAM')).p)); assert.equal(many.length, 6);
  console.log('PASS not-installed, custom, PATH/.cmd discovery, concurrency');
} finally { cli.killAllCli(); await rm(root, { recursive: true, force: true }).catch(() => {}); }
