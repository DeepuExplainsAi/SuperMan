#!/usr/bin/env node
// Regression: an uploaded file's real OS path must pass attachmentSchema (it was hard-coded to /root/uploads).
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
const root = await mkdtemp(join(process.cwd(), '.data-attach-test-'));
Object.assign(process.env, { SUPERMAN_LOCAL_MODE: '1', SUPERMAN_APP_DATA: root, SUPERMAN_WORKSPACE: join(root, 'workspace'), NODE_ENV: 'test' });
try {
  const { attachmentsSchema, uploadFolderOf } = await import('../src/lib/agent/attachments.ts');
  const { uploadsDir } = await import('../src/lib/local/paths.ts');
  const id = 'a1b2c3d4e5f6a1b2c3d4e5f6';
  const file = join(uploadsDir(), id, 'report.txt');
  await mkdir(join(uploadsDir(), id), { recursive: true });
  await writeFile(file, 'x');
  const ok = (path) => attachmentsSchema.safeParse([{ name: 'f', path }]).success;
  assert(ok(file), 'real uploaded path is accepted');
  assert.equal(uploadFolderOf(file), join(uploadsDir(), id));
  assert(!ok('/root/uploads/' + id + '/report.txt'), 'foreign /root path rejected');
  assert(!ok(join(uploadsDir(), id, '..', '..', 'secrets.json')), 'traversal rejected');
  assert(!ok(join(uploadsDir(), 'short', 'a.txt')), 'bad id rejected');
  assert(!ok(join(root, 'workspace', 'a.txt')), 'outside uploads rejected');
  assert(!ok('relative/a.txt'), 'relative rejected');
  const outside = join(root, 'outside.txt'); await writeFile(outside, 'secret');
  const link = join(uploadsDir(), id, 'link.txt');
  try { await symlink(outside, link); assert(!ok(link), 'symlink escape rejected'); } catch (e) { if (e.code !== 'EPERM') throw e; }
  console.log('PASS attachments: local upload paths accepted, escapes rejected');
} finally { await rm(root, { recursive: true, force: true }); }
