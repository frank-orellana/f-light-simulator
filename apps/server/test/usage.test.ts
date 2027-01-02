import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import worker from '../src/index.ts';
import { sqliteD1 } from './sqliteD1.ts';
import { testStores } from './stores.ts';

const ORIGIN = 'https://fly.example';
const PATH = '/v1/usage/ask-first';
const from = (country?: string) => ({ headers: { origin: ORIGIN, ...(country && { 'cf-ipcountry': country }) } });

test('whether a player must be asked first, from the country, which is not sent back', async () => {
  const app = createApp({ stores: testStores(), allowedOrigins: [ORIGIN] });
  for (const [country, ask] of [['DE', true], ['GB', true], ['NO', true], ['US', false], ['CH', false], ['XX', null], ['T1', null], [undefined, null]] as const) {
    const res = await app.request(PATH, from(country));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ask }, String(country));
    assert.equal(res.headers.get('cache-control'), 'no-store', 'another player must not get this answer');
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  }
});

test('neither the country nor the address is logged or stored', async (t) => {
  const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => t.mock.method(console, name, () => undefined));
  // Nothing of any store may be used.
  const store = new Proxy({}, { get(_, name) { throw new Error(`used ${String(name)}`); } });
  const stores = new Proxy({} as ReturnType<typeof testStores>, { get: () => store });
  const app = createApp({ stores, allowedOrigins: [ORIGIN] });
  const res = await app.request(PATH, { headers: { 'cf-ipcountry': 'FR', 'cf-connecting-ip': '203.0.113.9' } });
  assert.deepEqual(await res.json(), { ask: true });
  for (const log of logged) assert.equal(log.mock.callCount(), 0);
});

test('a dev server, with no Cloudflare before it, answers as outside the EU; a deployed one says unknown', async () => {
  const env = { DB: sqliteD1(), ALLOWED_ORIGINS: ORIGIN, RATE_LIMITER: { limit: async () => ({ success: true }) }, DEV_WRITES: '1' };
  const ask = async (base: string) => (await worker.fetch(new Request(base + PATH), env)).json();
  assert.deepEqual(await ask('http://127.0.0.1:8787'), { ask: false });
  assert.deepEqual(await ask('https://api.example.com'), { ask: null });
});
