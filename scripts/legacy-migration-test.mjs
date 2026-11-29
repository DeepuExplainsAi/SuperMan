#!/usr/bin/env node
// Fixture test: an old-named install is COPIED to the new locations, never modified or deleted.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
const { migrateLegacyData, applyLegacyEnv, legacyAppDataDirs, legacyWorkspaceDir } = await import('../src/lib/local/legacy.ts');
const home = await mkdtemp(join(process.cwd(), '.data-legacy-test-'));
try {
  const env = { APPDATA: join(home, 'AppData', 'Roaming'), USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local', 'share') };
  const platform = process.platform;
  const oldData = legacyAppDataDirs(platform, env, home)[0];
  const oldWs = legacyWorkspaceDir(platform, env, home);
  const put = async (p, c) => { await mkdir(join(p, '..'), { recursive: true }); await writeFile(p, c); };
  await put(join(oldData, 'secrets.json'), '{"APP_ENCRYPTION_KEY":"k"}');
  await put(join(oldData, 'pgdata', 'PG_VERSION'), '17');
  await put(join(oldWs, 'uploads', 'a'.repeat(24), 'f.txt'), 'file');
  await put(join(oldWs, 'sites', 's1', '.openman', 'data', 'app.db'), 'db');
  const newData = join(home, 'new-data'), newWs = join(home, 'new-ws');

  const r = migrateLegacyData({ appData: newData, workspace: newWs, platform, env, home });
  assert.equal(r.appData, oldData); assert.equal(r.workspace, oldWs);
  assert.equal(await readFile(join(newData, 'secrets.json'), 'utf8'), '{"APP_ENCRYPTION_KEY":"k"}');
  assert(existsSync(join(newData, 'pgdata', 'PG_VERSION')));
  assert.equal(await readFile(join(newWs, 'uploads', 'a'.repeat(24), 'f.txt'), 'utf8'), 'file');
  assert.equal(await readFile(join(newWs, 'sites', 's1', '.superman', 'data', 'app.db'), 'utf8'), 'db');
  assert(!existsSync(join(newWs, 'sites', 's1', '.openman')), 'copy renamed the site folder');
  assert(existsSync(join(oldData, 'secrets.json')) && existsSync(join(oldWs, 'sites', 's1', '.openman', 'data', 'app.db')), 'old data untouched');

  await writeFile(join(newData, 'secrets.json'), '{"APP_ENCRYPTION_KEY":"new"}');
  assert.deepEqual(migrateLegacyData({ appData: newData, workspace: newWs, platform, env, home }), { appData: null, workspace: null });
  assert.equal(await readFile(join(newData, 'secrets.json'), 'utf8'), '{"APP_ENCRYPTION_KEY":"new"}', 'existing new data is never overwritten');
  assert.deepEqual(migrateLegacyData({ appData: null, workspace: null, platform, env, home }), { appData: null, workspace: null });

  const e = { OPENMAN_APP_PORT: '1', OPENMAN_X: 'old', SUPERMAN_X: 'new' };
  applyLegacyEnv(e);
  assert.equal(e.SUPERMAN_APP_PORT, '1'); assert.equal(e.SUPERMAN_X, 'new');
  console.log('PASS legacy migration copies data, renames site folders in the copy, keeps old data; legacy env fallback');
} finally { await rm(home, { recursive: true, force: true }); }
