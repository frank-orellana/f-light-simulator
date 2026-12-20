// The Worker's entry point (src/index.ts) with a stand-in D1: DEV_WRITES opens dev mode only
// for requests to this PC or its network, so a deployed Worker with it set stays closed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import { isLocalHost } from '../src/http.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const open = { limit: async () => ({ success: true }) };
const devEnv = () => ({ DB: sqliteD1(), ALLOWED_ORIGINS: ORIGIN, RATE_LIMITER: open, DEV_WRITES: '1' });

test('local hosts: this PC, its network and machine names; public names are not', () => {
  for (const host of [
    'localhost', 'api.localhost', '127.0.0.1', '127.8.0.1', '10.0.0.5', '172.16.0.1', '172.31.255.1',
    '192.168.1.20', '169.254.3.4', '[::1]', '::1', '[fd12:3456::1]', 'fe80::1', '::ffff:192.168.1.2',
    new URL('http://[::ffff:192.168.1.2]').hostname, '[fc00::1]', '[febf::1]',
    'frank-omen-win', 'frank-omen-win.local', 'pc.lan', 'pc.home.arpa', 'box.internal', 'LOCALHOST.',
  ]) assert.ok(isLocalHost(host), host);
  for (const host of [
    'f-light-server.someone.workers.dev', 'api.example.com', '8.8.8.8', '172.32.0.1', '172.15.0.1',
    '192.169.0.1', '[2001:db8::1]', '::ffff:8.8.8.8', 'localhost.example.com', '',
    '[fc::1]', '[fd1::1]', '[fe8::1]', '[fec0::1]', new URL('http://[::ffff:8.8.8.8]').hostname,
  ]) assert.ok(!isLocalHost(host), host);
});

test('a deployed Worker with DEV_WRITES refuses dev mode, even with AUTH_BASE_URL unset', async () => {
  const env = devEnv();
  const deployed = 'https://f-light-server.someone.workers.dev';
  const seed = await worker.fetch(new Request(`${deployed}/v1/controllers/seed`, { method: 'POST' }), env);
  assert.equal(seed.status, 403, 'controller writes stay closed');
  assert.equal((await worker.fetch(new Request(`${deployed}/v1/controllers`), env)).status, 403);
  // No AUTH_SECRET: without dev mode there is no fallback signing secret, so no auth at all.
  const session = await worker.fetch(new Request(`${deployed}/v1/auth/get-session`), env);
  assert.equal(session.status, 503);
  assert.deepEqual(await session.json(), { error: 'auth_not_configured' });
});

test('the local dev server keeps dev mode: from this PC and from a phone on the LAN', async () => {
  const env = devEnv();
  for (const base of ['http://127.0.0.1:8787', 'http://192.168.1.20:5173']) {
    const seed = await worker.fetch(new Request(`${base}/v1/controllers/seed`, { method: 'POST' }), env);
    assert.equal(seed.status, 200, base);
    const session = await worker.fetch(new Request(`${base}/v1/auth/get-session`), env);
    assert.notEqual(session.status, 503, base);
  }
  // The same env answering a public name afterwards still refuses (one app per mode).
  const after = await worker.fetch(new Request('https://api.example.com/v1/controllers/seed', { method: 'POST' }), env);
  assert.equal(after.status, 403);
});

test('without DEV_WRITES even a local request has no dev mode', async () => {
  const env = { ...devEnv(), DEV_WRITES: undefined };
  const seed = await worker.fetch(new Request('http://127.0.0.1:8787/v1/controllers/seed', { method: 'POST' }), env);
  assert.equal(seed.status, 403);
});
