/* eslint @typescript-eslint/no-require-imports: "off" -- Loaded by Node --require before the production entry point. */
// Test-only guard: reject and record any attempt to contact the removed cloud backends.
const fs = require('node:fs');
const blocked = (value) => {
  let host = '';
  try { host = typeof value === 'string' || value instanceof URL ? new URL(value).hostname : value?.hostname || value?.host || ''; } catch { return; }
  if (/(^|\.)orgo\.(?:ai|dev)$|(^|\.)supabase\.co$/i.test(host)) {
    if (process.env.SUPERMAN_NETWORK_AUDIT) fs.appendFileSync(process.env.SUPERMAN_NETWORK_AUDIT, host + '\n');
    throw new Error('Removed cloud backend requested: ' + host);
  }
};
for (const name of ['node:http', 'node:https']) {
  const transport = require(name);
  for (const method of ['request', 'get']) {
    const original = transport[method]; transport[method] = function (...args) { blocked(args[0]); return original.apply(this, args); };
  }
}
const originalFetch = globalThis.fetch;
globalThis.fetch = function (input, init) { blocked(typeof input === 'object' && input.url ? input.url : input); return originalFetch(input, init); };

// Socket level: covers every transport (undici fetch, ws, raw net, dns), not only http/https/fetch.
// SUPERMAN_NETWORK_AUDIT_ALL=<file> logs every non-loopback target; SUPERMAN_NETWORK_BLOCK=1 also refuses it.
const net = require('node:net');
const dns = require('node:dns');
const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|::1|\[::1\]|0\.0\.0\.0)$/i;
const external = (host) => !!host && !LOOPBACK.test(String(host));
const record = (host) => {
  if (process.env.SUPERMAN_NETWORK_AUDIT_ALL) fs.appendFileSync(process.env.SUPERMAN_NETWORK_AUDIT_ALL, host + '\n');
  if (/(^|\.)orgo\.(?:ai|dev)$|(^|\.)supabase\.co$/i.test(host) && process.env.SUPERMAN_NETWORK_AUDIT) fs.appendFileSync(process.env.SUPERMAN_NETWORK_AUDIT, host + '\n');
  if (process.env.SUPERMAN_NETWORK_BLOCK === '1') throw new Error('Outbound network blocked: ' + host);
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = args[0];
  const host = o && typeof o === 'object' ? (o.path ? '' : o.host || 'localhost') : typeof args[1] === 'string' ? args[1] : 'localhost';
  if (external(host)) record(host);
  return connect.apply(this, args);
};
const lookup = dns.lookup;
dns.lookup = function (hostname, ...rest) { if (external(hostname) && !/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) record(hostname); return lookup.call(this, hostname, ...rest); };
