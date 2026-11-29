#!/usr/bin/env node
// Regression: an uploaded file's real OS path must be accepted as an attachment (it was rejected: /root-only regex).
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
const root = await mkdtemp(join(process.cwd(), '.data-attach-test-'));
Object.assign(process.env, { SUPERMAN_LOCAL_MODE: '1', SUPERMAN_APP_DATA: root, SUPERMAN_WORKSPACE: join(root, 'workspace'), NODE_ENV: 'test' });
try {
  const { attachmentsSchema, isUploadPath } = await import('../src/lib/agent/attachments.ts');
  const { uploadsDir } = await import('../src/lib/local/paths.ts');
  const id = 'a'.repeat(24);
  const good = join(uploadsDir(), id, 'report.pdf');
  await mkdir(join(uploadsDir(), id), { recursive: true });
  await writeFile(good, 'x');
  assert(isUploadPath(good), 'real upload path accepted');
  assert.equal(attachmentsSchema.safeParse([{ name: 'report.pdf', path: good }]).success, true);
  for (const bad of ['/root/uploads/' + id + '/x', join(uploadsDir(), id, '..', 'x'), join(uploadsDir(), 'short', 'x'), join(uploadsDir(), id, 'a', 'b'), join(root, 'secrets.json'), 'relative/x', join(uploadsDir(), id)])
    assert.equal(isUploadPath(bad), false, bad);
  const outside = join(root, 'outside.txt'); await writeFile(outside, 'secret');
  try { await symlink(outside, join(uploadsDir(), id, 'link.txt')); assert.equal(isUploadPath(join(uploadsDir(), id, 'link.txt')), false, 'symlink escape'); } catch (e) { if (e.code !== 'EPERM') throw e; }
  console.log('PASS attachments accept real upload paths, reject traversal/symlink escape');
} finally { await rm(root, { recursive: true, force: true }); }
