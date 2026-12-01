#!/usr/bin/env node
// Composio connector parsing, offline: v3.1 shapes, older shapes, junk. No network, no key, no database writes.
import assert from 'node:assert/strict';
const c = await import('../src/lib/connectors/composio.ts');

// v3.1 toolkits: { items: [{ slug, name, meta: { categories: [{ name }] }, tools }] }
assert.deepEqual(
  c.normaliseToolkits({ items: [
    { slug: 'gmail', name: 'Gmail', meta: { categories: [{ name: 'communication' }] }, tools: [{ slug: 'GMAIL_SEND_EMAIL' }, { slug: 'GMAIL_FETCH_EMAILS' }] },
    { slug: 'github', name: 'GitHub', tools_count: 12 },
    { name: 'no slug, skipped' },
  ], next_cursor: null }),
  [{ slug: 'github', name: 'GitHub', tools: 12 }, { slug: 'gmail', name: 'Gmail', category: 'communication', tools: 2 }],
);
// legacy shapes: data array, bare array, and nonsense
assert.deepEqual(c.normaliseToolkits({ data: [{ key: 'slack', name: 'Slack' }] }), [{ slug: 'slack', name: 'Slack' }]);
assert.deepEqual(c.normaliseToolkits([{ slug: 'notion' }]), [{ slug: 'notion', name: 'notion' }]);
assert.deepEqual(c.normaliseToolkits({ items: 'nope' }), []);
assert.deepEqual(c.normaliseToolkits(null), []);

// connected accounts: toolkit object or slug string, id or nanoid
assert.deepEqual(
  c.normaliseConnections({ items: [
    { id: 'ca_1', toolkit: { slug: 'gmail' }, status: 'ACTIVE' },
    { nanoid: 'ca_2', toolkit_slug: 'github' },
    { status: 'ACTIVE' },
  ] }),
  [{ id: 'ca_1', toolkit: 'gmail', status: 'ACTIVE' }, { id: 'ca_2', toolkit: 'github', status: 'unknown' }],
);
assert.deepEqual(c.normaliseConnections(undefined), []);
assert.equal(c.COMPOSIO_MCP_URL, 'https://connect.composio.dev/mcp');
console.log('PASS composio: toolkit and connected-account parsing (v3.1 + legacy shapes), MCP URL');
