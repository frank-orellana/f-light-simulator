// One address is mailed only so many codes (CODE_LIMITS), and being limited tells nothing about an account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { cleanUp } from '../src/cleanUp.ts';
import { d1Stores } from '../src/d1/index.ts';
import { memoryStores, type Stores } from '../src/stores/index.ts';
import { mailbox, register } from './register.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example', API = 'https://api.fly.example';
const HOUR = 60 * 60 * 1000;
const KNOWN = 'known@example.com', UNKNOWN = 'unknown@example.com';

function server(stores: Stores) {
  const mail = mailbox(), clock = { now: Date.now() };
  const app = createApp({
    stores, allowedOrigins: [ORIGIN], now: () => clock.now,
    auth: { secret: 'test-auth-secret-with-at-least-32-characters-0123456789', baseURL: API, sendEmail: mail.sendEmail },
  });
  const post = async (path: string, body: object) => {
    const res = await app.request(`${API}/v1/auth/${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() as { code?: string }, headers: [...res.headers].filter(([name]) => name !== 'set-cookie') };
  };
  const code = (email: string) => post('email-otp/send-verification-otp', { email, type: 'sign-in' });
  const statuses = async (n: number, ask: () => Promise<{ status: number }>) => {
    const got: number[] = [];
    for (let i = 0; i < n; i++) got.push((await ask()).status);
    return got;
  };
  return { app, clock, post, code, statuses, sent: mail.sent };
}

for (const [name, make] of [['memory', () => memoryStores()], ['D1', () => d1Stores(sqliteD1())]] as const) {
  test(`${name}: over the limit every address gets the same answer, and the last code still works`, async () => {
    const { app, clock, post, code, statuses, sent } = server(make());
    await register(app, sent, { email: KNOWN });
    clock.now += HOUR;
    sent.length = 0;
    for (const email of [KNOWN, UNKNOWN]) assert.deepEqual(await statuses(5, () => code(email)), [200, 200, 200, 200, 200]);
    const refused = await code(KNOWN);
    assert.equal(refused.status, 429);
    assert.equal(refused.body.code, 'TOO_MANY_CODES');
    for (const email of [KNOWN, UNKNOWN, 'Known@Example.com']) {
      assert.deepEqual(await code(email), refused);
      assert.deepEqual(await post('email-otp/request-password-reset', { email }), refused);
      assert.deepEqual(await post('forget-password/email-otp', { email }), refused);
    }
    assert.equal(sent.length, 10);
    assert.equal((await code('another@example.com')).status, 200);
    for (const email of [KNOWN, UNKNOWN]) {
      const otp = sent.filter((m) => m.to === email).at(-1)!.otp;
      assert.equal((await post('sign-in/email-otp', { email, otp })).status, 200);
    }
  });

  test(`${name}: resets count too, for an address with no account, and the hour and the day pass`, async () => {
    const { clock, post, code, statuses } = server(make());
    const reset = () => post('email-otp/request-password-reset', { email: UNKNOWN });
    assert.deepEqual(await statuses(3, reset), [200, 200, 200]);
    assert.deepEqual(await statuses(3, () => code(UNKNOWN)), [200, 200, 429]);
    clock.now += HOUR;
    assert.deepEqual(await statuses(6, reset), [200, 200, 200, 200, 200, 429]);
    clock.now += HOUR;
    assert.equal((await code(UNKNOWN)).status, 429, 'ten in the day');
    clock.now += 22 * HOUR;
    assert.equal((await code(UNKNOWN)).status, 200);
  });

  test(`${name}: requests at the same time do not pass the limit`, async () => {
    const { code, sent } = server(make());
    const got = await Promise.all(Array.from({ length: 12 }, () => code(UNKNOWN)));
    assert.equal(got.filter((r) => r.status === 200).length, 5);
    assert.equal(sent.length, 5);
  });
}

test('D1 keeps the address only as a hash, until the daily clean-up a day later', async () => {
  const db = sqliteD1(), stores = d1Stores(db), { clock, code } = server(stores);
  const rows = async () => (await db.prepare('SELECT address, at FROM code_requests').bind().all<{ address: string; at: number }>()).results;
  await code(UNKNOWN);
  const [row] = await rows();
  assert.match(row.address, /^[0-9a-f]{64}$/);
  await cleanUp(stores, clock.now + 23 * HOUR);
  assert.equal((await rows()).length, 1);
  await cleanUp(stores, clock.now + 24 * HOUR);
  assert.equal((await rows()).length, 0);
});
