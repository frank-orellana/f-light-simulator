// The owner finds and deletes a player's account by its email address or handle (pnpm accounts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import type { FoundAccount } from '../src/stores/auth.ts';
import { memoryStores, type Stores } from '../src/stores/index.ts';
import { mailbox, register } from './register.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example', API = 'https://api.fly.example', TOKEN = 'the-owner';
const INSTALL = '6f1c5bb8-3d1b-4b52-9f0e-2f4c5a7d9e10';

async function server(stores: Stores) {
  const mail = mailbox();
  const app = createApp({
    stores, allowedOrigins: [ORIGIN], ownerAccess: { adminToken: TOKEN },
    auth: { secret: 'test-auth-secret-with-at-least-32-characters-0123456789', baseURL: API, sendEmail: mail.sendEmail },
  });
  const ask = async (action: string, body: string, token?: string) => {
    const res = await app.request(`${API}/v1/accounts/${action}`, { method: 'POST', body, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.status, body: await res.json() as { account?: FoundAccount; error?: string }, cache: res.headers.get('cache-control') };
  };
  /** A player with a handle, a saved install and a session; `signedIn` tells whether that still counts. */
  const player = async (email: string, handle: string) => {
    const res = await register(app, mail.sent, { email });
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const headers = { origin: ORIGIN, 'content-type': 'application/json', cookie };
    assert.equal((await app.request(`${API}/v1/account/identity`, { method: 'PATCH', headers, body: JSON.stringify({ handle }) })).status, 200);
    assert.equal((await app.request(`${API}/v1/account/install`, { method: 'POST', headers, body: JSON.stringify({ installId: INSTALL }) })).status, 204);
    return { signedIn: async () => (await app.request(`${API}/v1/account/export`, { headers })).status === 200 };
  };
  const owner = (action: string, account: string) => ask(action, JSON.stringify({ account }), TOKEN);
  return { ask, owner, player };
}

for (const [name, make] of [['memory', () => memoryStores()], ['D1', () => d1Stores(sqliteD1())]] as const) {
  test(`${name}: the owner finds an account by email or handle, and deletes only that one`, async () => {
    const stores = make(), { owner, player } = await server(stores);
    const ana = await player('ana@example.com', 'ana_flies'), bob = await player('bob@example.com', 'bob_flies');
    const found = await owner('find', ' Ana@Example.com ');
    assert.equal(found.status, 200);
    assert.equal(found.cache, 'private, no-store');
    const account = found.body.account!;
    assert.deepEqual([account.email, account.handle, account.name], ['ana@example.com', 'ana_flies', 'Pilot']);
    assert.ok(Date.parse(account.createdAt) > Date.now() - 60_000);
    for (const text of ['ana_flies', '@Ana_Flies']) assert.deepEqual((await owner('find', text)).body, { account });
    assert.ok(await ana.signedIn(), 'finding deletes nothing');

    assert.deepEqual((await owner('delete', '@ana_flies')).body, { account });
    assert.equal(await ana.signedIn(), false);
    assert.deepEqual(await stores.profiles.listInstalls(account.id), []);
    for (const text of ['ana@example.com', 'ana_flies']) {
      for (const action of ['find', 'delete']) assert.deepEqual(await owner(action, text), { status: 404, body: { error: 'no_account' }, cache: 'private, no-store' });
    }
    assert.ok(await bob.signedIn());
    assert.equal((await owner('find', 'bob@example.com')).status, 200);
  });

  test(`${name}: nobody else may ask, and a body that names no account is refused`, async () => {
    const { ask, owner, player } = await server(make());
    const ana = await player('ana@example.com', 'ana_flies');
    const body = JSON.stringify({ account: 'ana@example.com' });
    for (const action of ['find', 'delete']) {
      for (const token of [undefined, 'another']) assert.equal((await ask(action, body, token)).status, 403);
      for (const bad of ['', '{', 'null', '[]', '{"account":5}', '{"account":" "}']) assert.equal((await ask(action, bad, TOKEN)).status, 400, bad);
      assert.equal((await owner(action, 'x'.repeat(3000))).status, 413);
    }
    assert.ok(await ana.signedIn());
  });
}

test('D1 keeps no row of a deleted account', async () => {
  const db = sqliteD1(), { owner, player } = await server(d1Stores(db));
  await player('ana@example.com', 'ana_flies');
  const rows = () => ['user', 'session', 'user_installs'].map((table) => (db.raw.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number }).n);
  assert.deepEqual(rows(), [1, 1, 1]);
  assert.equal((await owner('delete', 'ana@example.com')).status, 200);
  assert.deepEqual(rows(), [0, 0, 0]);
});
