// "Contact me" on a bug report: the account comes from the session, only when ticked, and goes when the account does.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import type { KeptBug } from '@f-light/core/bugReport';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import { memoryFiles } from '../src/stores/bugs.ts';
import { memoryStores } from '../src/stores/index.ts';
import { sqliteD1 } from './sqliteD1.ts';

const WEB = 'https://fly.example', APP = 'flight://game', API = 'https://api.fly.example';
const SECRET = 'test-auth-secret-with-at-least-32-characters-0123456789', OWNER = 'the-owner';
const INSTALL = '3f0c1f0e-7c55-4d0e-9a0e-0d6f1a2b3c4d';
const report = {
  v: 1, id: '1226-K7FQ2', kind: 'bug', at: 5, description: 'The wing is gone', appVersion: '0.2.0', stage: 'dev', runtime: 'web', browser: 'Firefox 146 Windows',
  installId: INSTALL, info: {},
};

/** A server, where players are signed in by the rows Better Auth itself keeps. */
function server(stores: ReturnType<typeof memoryStores> | ReturnType<typeof d1Stores>) {
  let asked = 0;
  const make = stores.auth.adapter;
  const auth = { ...stores.auth, adapter: ((options) => {
    const db = make(options);
    return { ...db, findOne: (query) => { asked++; return db.findOne(query); } };
  }) as typeof make };
  const app = createApp({ stores: { ...stores, auth }, allowedOrigins: [WEB], appOrigins: [APP], ownerAccess: { adminToken: OWNER }, auth: { secret: SECRET, baseURL: API } });
  const at = new Date(), rows = make({});
  return {
    stores, rows,
    asked: () => asked,
    async signIn(id: string, email: string) {
      await rows.create({ model: 'user', forceAllowId: true, data: { id, name: 'Pilot', email, emailVerified: true, createdAt: at, updatedAt: at } });
      await rows.create({
        model: 'session', forceAllowId: true,
        data: { id: `s-${id}`, token: `token-${id}`, userId: id, expiresAt: new Date(Date.now() + 86_400_000), createdAt: at, updatedAt: at },
      });
      const signed = `token-${id}.${createHmac('sha256', SECRET).update(`token-${id}`).digest('base64')}`;
      return { cookie: { origin: WEB, cookie: `__Secure-better-auth.session_token=${encodeURIComponent(signed)}` }, app: { origin: APP, authorization: `Bearer ${signed}` } };
    },
    async send(json: object, headers: Record<string, string> = {}) {
      const body = new FormData();
      body.set('report', JSON.stringify({ ...report, ...json }));
      const res = await app.request(new Request(`${API}/v1/bugs`, { method: 'POST', body, headers }));
      assert.equal(res.status, 201);
      return res;
    },
    async read(id = report.id) {
      const headers = { authorization: `Bearer ${OWNER}` };
      const one = await (await app.request(`${API}/v1/bugs/${id}`, { headers })).json() as KeptBug;
      const { bugs } = await (await app.request(`${API}/v1/bugs`, { headers })).json() as { bugs: KeptBug[] };
      assert.deepEqual(bugs.find((b) => b.report.id === id), one);
      assert.equal(one.report.installId, INSTALL); // as today, ticked or not
      return one;
    },
  };
}

for (const [name, make] of [['memory', memoryStores], ['D1', () => d1Stores(sqliteD1(), undefined, memoryFiles())]] as const) {
  test(`${name}: a ticked report is kept with the account of the session, website and app alike`, async () => {
    const s = server(make()), amelia = await s.signIn('amelia', 'amelia@example.com');
    await s.send({ contact: true }, amelia.cookie);
    assert.deepEqual((await s.read()).contact, { email: 'amelia@example.com' });
    const res = await s.send({ id: '1226-AAAAA', contact: true }, amelia.app);
    assert.equal(res.headers.get('access-control-allow-origin'), APP);
    assert.deepEqual((await s.read('1226-AAAAA')).contact, { email: 'amelia@example.com' });
    assert.ok(!JSON.stringify((await s.read()).report).includes('contact'));

    // The address is looked up when the report is read.
    await s.rows.update({ model: 'user', where: [{ field: 'id', value: 'amelia' }], update: { email: 'new@example.com' } });
    assert.deepEqual((await s.read()).contact, { email: 'new@example.com' });

    await s.stores.auth.deleteUser('amelia');
    assert.equal((await s.read()).contact, undefined);
    assert.equal((await s.read()).report.description, report.description);
  });

  test(`${name}: an unticked report has nothing of the account, and the session is not looked up`, async () => {
    const s = server(make()), amelia = await s.signIn('amelia', 'amelia@example.com'), before = s.asked();
    await s.send({}, amelia.cookie);
    await s.send({ id: '1226-AAAAA', contact: false }, amelia.app);
    assert.equal(s.asked(), before);
    await s.send({ id: '1226-BBBBB', contact: true }, amelia.cookie);
    assert.ok(s.asked() > before); // it does count them
    for (const id of [report.id, '1226-AAAAA']) assert.ok(!/contact|amelia/.test(JSON.stringify(await s.read(id))));
  });

  test(`${name}: a ticked report without a session is kept without an account, whoever it names`, async () => {
    const s = server(make()), amelia = await s.signIn('amelia', 'amelia@example.com');
    const named = { contact: true, userId: 'amelia', user_id: 'amelia', contactFor: 'amelia', email: 'amelia@example.com' };
    await s.send(named);
    await s.send({ ...named, id: '1226-AAAAA' }, { origin: WEB, cookie: '__Secure-better-auth.session_token=wrong.wrong' });
    await s.send({ ...named, id: '1226-BBBBB' }, { ...amelia.cookie, origin: 'https://elsewhere.example' }); // another site's page
    await s.send({ ...named, id: '1226-CCCCC' }, { ...amelia.cookie, origin: APP }); // an app counts by its token only
    for (const id of [report.id, '1226-AAAAA', '1226-BBBBB', '1226-CCCCC']) assert.ok(!/contact|amelia/.test(JSON.stringify(await s.read(id))), id);
    const bessie = await s.signIn('bessie', 'bessie@example.com');
    await s.send({ ...named, id: '1226-DDDDD' }, bessie.cookie);
    assert.deepEqual((await s.read('1226-DDDDD')).contact, { email: 'bessie@example.com' });
  });

  test(`${name}: a player from Steam without an address may be written to, but nowhere`, async () => {
    const s = server(make()), steam = await s.signIn('steam', 'steam-76561198000000001@steam.invalid');
    await s.send({ contact: true }, steam.cookie);
    assert.deepEqual((await s.read()).contact, { email: null });
  });
}
