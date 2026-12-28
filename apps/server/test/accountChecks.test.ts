// The account routes' refusals, the sign-in code's attempts and the daily clean-up (todo/bugs.md,
// "Expand server tests for handle/identity/password/OTP/cron").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import type { EmailMessage } from '../src/email.ts';
import worker from '../src/index.ts';
import { memoryStores, type Stores } from '../src/stores/index.ts';
import { registrationCookie } from './eligibility.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const BASE_URL = 'https://api.fly.example';
const TEST_SECRET = 'test-auth-secret-with-at-least-32-characters-0123456789';
const DAY = 24 * 60 * 60 * 1000;

const cookieHeader = (res: Response) => (res.headers.getSetCookie?.() ?? [])
  .map((c) => c.split(';')[0]).filter((pair) => !pair.endsWith('=')).join('; ');

function appWith(make: () => Stores) {
  const sent: EmailMessage[] = [];
  const app = createApp({
    stores: make(), allowedOrigins: [ORIGIN],
    auth: { secret: TEST_SECRET, baseURL: BASE_URL, sendEmail: async (msg) => { sent.push(msg); } },
  });
  /** As registration asks: after the age and country check, which mails a code to a new address too. */
  const sendCode = async (email: string) => app.request(`${BASE_URL}/v1/auth/email-otp/send-verification-otp`, {
    method: 'POST', headers: { cookie: await registrationCookie(app), 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email, type: 'sign-in' }),
  });
  const signIn = async (email: string, otp: string) => app.request(`${BASE_URL}/v1/auth/sign-in/email-otp`, {
    method: 'POST', headers: { cookie: await registrationCookie(app), 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email, otp }),
  });
  /** A new account, signed in: its session cookie. */
  const account = async (email: string) => {
    await sendCode(email);
    const res = await signIn(email, sent.at(-1)!.otp);
    assert.equal(res.status, 200);
    return cookieHeader(res);
  };
  return { app, sent, sendCode, signIn, account };
}

const json = (method: string, body: unknown, headers: Record<string, string> = {}) =>
  ({ method, headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

for (const [name, make] of [['memory', () => memoryStores()], ['D1', () => d1Stores(sqliteD1())]] as const) {
  test(`${name}: PATCH /v1/account/identity refuses what it cannot take, and an empty handle clears it`, async () => {
    const { app, account } = appWith(make);
    const cookie = await account('ident@example.com');
    const identity = (body: unknown, headers: Record<string, string> = { cookie }) =>
      app.request(`${BASE_URL}/v1/account/identity`, json('PATCH', body, headers));
    assert.equal((await identity({ displayName: 'Sky' }, {})).status, 401, 'no session');
    assert.equal((await identity({ displayName: 'Sky' }, { cookie, origin: 'https://evil.example' })).status, 403);
    for (const [body, error] of [
      ['[1, 2]', 'bad_json'], ['{nope', 'bad_json'], [{}, 'nothing_to_update'],
      [{ displayName: 42 }, 'invalid_display_name'], [{ handle: 42 }, 'invalid_handle'], [{ handle: 'a' }, 'invalid_handle'],
    ] as const) {
      const res = await identity(body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal((await res.json() as { error: string }).error, error, JSON.stringify(body));
    }
    assert.equal((await identity({ handle: 'x'.repeat(3000) })).status, 413);
    const set = await identity({ handle: 'ace_pilot' });
    assert.deepEqual(await set.json(), { displayName: 'Pilot', handle: 'ace_pilot' });
    const free = await (await app.request(`${BASE_URL}/v1/account/handle-available?handle=bad handle!`)).json() as { available: boolean };
    assert.equal(free.available, false, 'an invalid handle is never available');
  });

  test(`${name}: POST /v1/account/password needs a session and 8 to 128 characters`, async () => {
    const { app, account } = appWith(make);
    const cookie = await account('pass@example.com');
    const password = (newPassword: unknown, headers: Record<string, string> = { cookie }) =>
      app.request(`${BASE_URL}/v1/account/password`, json('POST', { newPassword }, headers));
    assert.equal((await password('long-enough-1', {})).status, 401);
    assert.equal((await password('long-enough-1', { cookie, origin: 'https://evil.example' })).status, 403);
    for (const bad of ['short', 'x'.repeat(129), 12345678, null]) assert.equal((await password(bad)).status, 400, String(bad));
    assert.equal((await password('long-enough-1')).status, 200);
    const signIn = await app.request(`${BASE_URL}/v1/auth/sign-in/email`, json('POST', { email: 'pass@example.com', password: 'long-enough-1' }));
    assert.equal(signIn.status, 200);
  });

  test(`${name}: a sign-in code takes five wrong tries, then not even the right one`, async () => {
    const { sent, sendCode, signIn } = appWith(make);
    assert.equal((await sendCode('tries@example.com')).status, 200);
    const right = sent.at(-1)!.otp;
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) assert.notEqual((await signIn('tries@example.com', wrong)).status, 200);
    assert.notEqual((await signIn('tries@example.com', right)).status, 200);
    // A new code works.
    await sendCode('tries@example.com');
    assert.equal((await signIn('tries@example.com', sent.at(-1)!.otp)).status, 200);
  });
}

test('the daily clean-up (the Worker\'s cron) drops events older than 180 days and keeps the rest', async () => {
  const db = sqliteD1();
  const env = { DB: db, ALLOWED_ORIGINS: ORIGIN, RATE_LIMITER: { limit: async () => ({ success: true }) } };
  const insert = db.raw.prepare(`INSERT INTO events (received_at, install_id, app_version, type, controller_key, payload)
    VALUES (?, 'install', 'a', 'session_start', NULL, '{}')`);
  const now = Date.now();
  insert.run(now - 181 * DAY);
  insert.run(now - 179 * DAY);
  insert.run(now);
  db.raw.prepare(`INSERT INTO errors (received_at, install_id, app_version, level, code, message, payload)
    VALUES (?, 'install', 'a', 'error', 'load', 'x', '{}')`).run(now - 200 * DAY);
  await worker.scheduled({}, env as never);
  const left = db.raw.prepare('SELECT received_at FROM events ORDER BY received_at').all().map((r) => Number(r.received_at));
  assert.deepEqual(left, [now - 179 * DAY, now]);
  assert.equal(Number(db.raw.prepare('SELECT COUNT(*) AS n FROM errors').get()!.n), 0);
});
