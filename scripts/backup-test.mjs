#!/usr/bin/env node
// Backup in one data dir, stage + restore into another across independent processes; secrets and rows must carry over.
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';
const root = await mkdtemp(join(process.cwd(), '.data-backup-test-'));
const dirs = { a: join(root, 'a'), b: join(root, 'b') };
const run = (dir, source) => {
  const child = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', source], { cwd: process.cwd(), env: { ...process.env, SUPERMAN_LOCAL_MODE: '1', SUPERMAN_APP_DATA: dir, SUPERMAN_WORKSPACE: join(dir, 'ws') }, stdio: 'inherit', timeout: 120000 });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(`subprocess exited ${child.status}`);
};
const backupFile = join(root, 'backup.json');
try {
  run(dirs.a, `import {getLocalDb} from './src/lib/local/db-adapter.ts'; import {createBackup} from './src/lib/local/backup.ts'; import {writeFileSync} from 'node:fs';
const pg=await getLocalDb(); await pg.exec("create table public.backup_probe(v text); insert into public.backup_probe values ('kept')");
writeFileSync(${JSON.stringify(backupFile)}, await createBackup()); await pg.close();`);
  run(dirs.b, `import {getLocalDb} from './src/lib/local/db-adapter.ts'; import {stageRestore} from './src/lib/local/backup.ts'; import {readFileSync} from 'node:fs';
const pg=await getLocalDb(); stageRestore(readFileSync(${JSON.stringify(backupFile)},'utf8')); await pg.close();`);
  run(dirs.b, `import assert from 'node:assert/strict'; import {getLocalDb} from './src/lib/local/db-adapter.ts';
const pg=await getLocalDb(); assert.equal((await pg.query('select v from public.backup_probe')).rows[0].v,'kept'); await pg.close();`);
  assert.deepEqual(JSON.parse(await readFile(await secretsOf(dirs.a))), JSON.parse(await readFile(await secretsOf(dirs.b))));
  assert((await readdir(dirs.b)).some((n) => n.startsWith('pgdata.before-restore-')));
  console.log('PASS backup, staged restore at next start, secrets carried over, old data kept');
} finally { await rm(root, { recursive: true, force: true }); }
async function secretsOf(dir) {
  const out = []; const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { if (e.name !== 'pgdata' && !e.name.startsWith('pgdata.')) await walk(p); } else if (e.name === 'secrets.json') out.push(p); } };
  await walk(dir); return out[0];
}
