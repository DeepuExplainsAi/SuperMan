#!/usr/bin/env node
// Live model lists against mocked provider endpoints: add/remove/rename, network failure, slow server, cache, free flags.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const root = await mkdtemp(join(tmpdir(), 'sm-models-'));
Object.assign(process.env, { SUPERMAN_LOCAL_MODE: '1', SUPERMAN_APP_DATA: root, SUPERMAN_WORKSPACE: join(root, 'ws'), NODE_ENV: 'test' });
const live = await import('../src/lib/local/providers/models-live.ts');
const { initLocalDb } = await import('../src/lib/local/db-adapter.ts');
let db; let state = { ids: ['m1', 'm2'], slow: 0, status: 200 };
const server = createServer((req, res) => {
  const reply = () => {
    if (state.status !== 200) { res.writeHead(state.status); return res.end('{}'); }
    const url = req.url.split('?')[0], H = { 'content-type': 'application/json' };
    res.writeHead(200, H);
    if (url.endsWith('/api/tags')) return res.end(JSON.stringify({ models: state.ids.map((name) => ({ name })) }));
    if (req.headers['x-goog-api-key']) return res.end(JSON.stringify({ models: [...state.ids.map((n) => ({ name: `models/${n}`, displayName: n, supportedGenerationMethods: ['generateContent'] })), { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] }] }));
    if (url.endsWith('/models')) return res.end(JSON.stringify({ data: state.ids.map((id) => ({ id, pricing: id.endsWith(':free') ? { prompt: '0', completion: '0' } : { prompt: '0.001', completion: '0.002' } })) }));
    res.end('{}');
  };
  if (state.slow) setTimeout(reply, state.slow); else reply();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  db = await initLocalDb();
  const ids = (l) => l.models.map((m) => m.id);
  // each provider's parser
  state.ids = ['llama3', 'qwen3'];
  assert.deepEqual(ids(await live.getModels({ provider: 'ollama', baseUrl: `${base}/v1`, refresh: true })), ['llama3', 'qwen3']);
  assert.deepEqual(ids(await live.getModels({ provider: 'lmstudio', baseUrl: `${base}/v1`, refresh: true })), ['llama3', 'qwen3']);
  state.ids = ['gpt-x', 'text-embedding-3', 'whisper-1', 'o9-mini'];
  assert.deepEqual(ids(await live.getModels({ provider: 'openai', baseUrl: `${base}/v1`, apiKey: 'k', refresh: true })), ['gpt-x', 'o9-mini']);
  state.ids = ['gemini-a', 'gemini-b'];
  assert.deepEqual(ids(await live.getModels({ provider: 'gemini', baseUrl: `${base}/v1beta/openai`, apiKey: 'k', refresh: true })), ['gemini-a', 'gemini-b']);
  state.ids = ['paid/one', 'free/two:free'];
  const or = await live.getModels({ provider: 'openrouter', baseUrl: `${base}/api/v1`, refresh: true });
  assert.deepEqual(or.models.map((m) => [m.id, m.free]), [['free/two:free', true], ['paid/one', false]]);
  console.log('PASS parsers: ollama, lmstudio, openai filter, gemini filter, openrouter free flag');
  // add / remove / rename
  const q = { provider: 'lmstudio', baseUrl: `${base}/v1` };
  state.ids = ['a', 'b']; await live.getModels({ ...q, refresh: true });
  state.ids = ['a', 'b', 'c']; assert.deepEqual(ids(await live.getModels({ ...q, refresh: true })), ['a', 'b', 'c']);
  state.ids = ['a', 'c']; let l = await live.getModels({ ...q, refresh: true }); assert.deepEqual(ids(l), ['a', 'c']);
  const gone = live.checkSavedModel('lmstudio', 'b', l); assert.equal(gone.available, false); assert.equal(gone.fallback, 'a'); assert.match(gone.notice, /no longer available/);
  state.ids = ['a', 'c2']; l = await live.getModels({ ...q, refresh: true }); assert.equal(live.checkSavedModel('lmstudio', 'c', l).available, false); // renamed
  assert.equal(live.checkSavedModel('lmstudio', 'a', l).available, true);
  assert.equal((await live.resolveModelForRun('lmstudio', 'c', q.baseUrl)).model, 'a');
  console.log('PASS add, remove, rename -> flagged + fallback');
  // fresh cache is served without a request; stale cache refreshes
  state.status = 500; l = await live.getModels(q); assert.equal(l.source, 'cache'); assert.equal(l.error, undefined);
  l = await live.getModels({ ...q, now: Date.now() + 25 * 3600 * 1000 }); assert.equal(l.source, 'cache'); assert.match(l.error, /HTTP 500/); assert.deepEqual(ids(l), ['a', 'c2']);
  // network failure + slow server: cached list + error, never throws
  await new Promise((r) => server.close(r)); l = await live.getModels({ ...q, refresh: true }); assert.equal(l.source, 'cache'); assert(l.error);
  // no cache + no server -> fallback (empty here), still no throw
  l = await live.getModels({ provider: 'ollama', baseUrl: 'http://127.0.0.1:1/v1', refresh: true }); assert.equal(l.source, 'fallback'); assert(l.error);
  console.log('PASS cache TTL, HTTP error and network failure keep the cached list');
  const slow = createServer((req, res) => setTimeout(() => res.end('{}'), 3000)); await new Promise((r) => slow.listen(0, '127.0.0.1', r));
  const t0 = Date.now(); l = await live.getModels({ provider: 'lmstudio', baseUrl: `http://127.0.0.1:${slow.address().port}/v1`, refresh: true, timeoutMs: 300 }); assert(Date.now() - t0 < 2000 && l.error, 'slow provider times out');
  slow.closeAllConnections(); slow.close();
  console.log('PASS slow provider times out without blocking');
  // host allowlist
  await assert.rejects(live.fetchLiveModels({ provider: 'openai', baseUrl: 'https://evil.example/v1', apiKey: 'k' }), /official HTTPS/);
  console.log('PASS host allowlist');
} finally { await db?.pgClient?.close?.().catch(() => {}); await rm(root, { recursive: true, force: true }).catch(() => {}); }
process.exit(0);
