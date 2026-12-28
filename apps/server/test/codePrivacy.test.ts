// A request for a code tells nobody whether an address has an account: the same answer, mail only where it may
// go, and the same answers to wrong codes afterwards.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import type { AuthConfig } from '../src/auth.ts';
import { d1Stores } from '../src/d1/index.ts';
import type { EmailMessage } from '../src/email.ts';
import worker from '../src/index.ts';
import { memoryStores, type Stores } from '../src/stores/index.ts';
import { registrationCookie } from './eligibility.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const BASE_URL = 'https://api.fly.example';
const SECRET = 'test-auth-secret-with-at-least-32-characters-0123456789';
const KNOWN = 'known@example.com';
const UNKNOWN = 'unknown@example.com';

function server(make: () => Stores, auth: Partial<AuthConfig> = {}) {
  const sent: EmailMessage[] = [];
  const app = createApp({
    stores: make(), allowedOrigins: [ORIGIN],
    auth: { secret: SECRET, baseURL: BASE_URL, sendEmail: async (msg) => { sent.push(msg); }, ...auth },
  });
  const post = (path: string, body: object, cookie = '') => app.request(`${BASE_URL}/v1/auth/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie }, body: JSON.stringify(body),
  });
  /** All a caller can see of an answer. */
  const answer = async (path: string, body: object) => {
    const res = await post(path, body);
    return { status: res.status, body: await res.text(), headers: [...res.headers] };
  };
  const signInCode = (email: string, cookie = '') => post('email-otp/send-verification-otp', { email, type: 'sign-in' }, cookie);
  /** An account registered with an email code, which has no password. */
  const register = async (email: string) => {
    const cookie = await registrationCookie(app);
    assert.equal((await signInCode(email, cookie)).status, 200);
    const res = await post('sign-in/email-otp', { email, otp: sent.at(-1)!.otp }, cookie);
    assert.equal(res.status, 200);
    sent.length = 0;
  };
  return { app, sent, post, answer, signInCode, register };
}

/** A six-digit code that no mail carried. */
const wrongCode = (sent: EmailMessage[]) => ['000000', '111111', '222222'].find((code) => sent.every((m) => m.otp !== code))!;

const storeCases = [
  ['memory', () => memoryStores()],
  ['D1', () => d1Stores(sqliteD1())],
] as const;

for (const [name, make] of storeCases) {
  test(`${name}: a sign-in code request answers alike with and without an account, and mails only the account`, async () => {
    const { sent, answer, post, register } = server(make);
    await register(KNOWN);
    const ask = (email: string) => answer('email-otp/send-verification-otp', { email, type: 'sign-in' });
    const known = await ask(KNOWN);
    assert.equal(known.status, 200);
    assert.deepEqual(await ask(UNKNOWN), known);
    assert.deepEqual(sent.map((m) => m.to), [KNOWN]);

    // Five wrong tries, then too many, for both; never a word about the age check.
    const otp = wrongCode(sent);
    for (let i = 0; i < 7; i++) {
      const wrong = await answer('sign-in/email-otp', { email: KNOWN, otp });
      assert.deepEqual(await answer('sign-in/email-otp', { email: UNKNOWN, otp }), wrong);
      assert.doesNotMatch(wrong.body, /ELIGIBILITY/);
    }
    // The account that was never there is still not there: registration makes it, as before.
    await register(UNKNOWN);
    assert.equal((await post('email-otp/send-verification-otp', { email: UNKNOWN, type: 'sign-in' })).status, 200);
    assert.deepEqual(sent.map((m) => m.to), [UNKNOWN]);
  });

  for (const [request, type] of [
    ['email-otp/request-password-reset', undefined],
    ['forget-password/email-otp', undefined],
    ['email-otp/send-verification-otp', 'forget-password'],
  ] as const) {
    test(`${name}: ${request} and wrong reset codes answer alike with and without an account`, async () => {
      const { sent, answer, register } = server(make);
      await register(KNOWN);
      // Twice: the second request starts both counts again.
      for (let round = 0; round < 2; round++) {
        const known = await answer(request, { email: KNOWN, type });
        assert.equal(known.status, 200);
        assert.deepEqual(await answer(request, { email: UNKNOWN, type }), known);
        const otp = wrongCode(sent);
        for (let i = 0; i < 7; i++) {
          const body = { otp, password: 'another-password' };
          assert.deepEqual(
            await answer('email-otp/reset-password', { email: UNKNOWN, ...body }),
            await answer('email-otp/reset-password', { email: KNOWN, ...body }),
            `try ${i + 1}`,
          );
        }
      }
      assert.deepEqual(sent.map((m) => m.to), [KNOWN, KNOWN]);
    });
  }

  test(`${name}: a reset gives an account made with an email code its first password`, async () => {
    const { sent, post, register } = server(make);
    await register(KNOWN);
    const signIn = () => post('sign-in/email', { email: KNOWN, password: 'first-password' });
    assert.notEqual((await signIn()).status, 200);
    assert.equal((await post('email-otp/request-password-reset', { email: KNOWN })).status, 200);
    const reset = await post('email-otp/reset-password', { email: KNOWN, otp: sent[0].otp, password: 'first-password' });
    assert.equal(reset.status, 200);
    assert.equal((await signIn()).status, 200);
  });
}

test('the answer does not wait for the mail, and a mail that fails is logged', async () => {
  let fail!: (err: Error) => void;
  const tasks: Promise<unknown>[] = [];
  const { signInCode, register, app } = server(memoryStores, { background: (task) => { tasks.push(task); } });
  await register(KNOWN);
  const slow = server(memoryStores, {
    sendEmail: () => new Promise<void>((_, reject) => { fail = reject; }), background: (task) => { tasks.push(task); },
  });
  const before = tasks.length;
  const res = await slow.signInCode(KNOWN, await registrationCookie(app));
  assert.equal(res.status, 200);
  assert.equal(tasks.length, before + 1);
  const log = mock.method(console, 'error', () => {});
  fail(new Error('email_delivery_failed'));
  await tasks.at(-1);
  assert.equal(log.mock.callCount(), 1);
  log.mock.restore();
  // No mail, no task: an address with no account.
  await signInCode(UNKNOWN);
  assert.equal(tasks.length, before + 1);
});

test('the Worker keeps a request running until its mail has gone', async () => {
  const env = {
    DB: sqliteD1(), ALLOWED_ORIGINS: 'http://localhost', DEV_WRITES: '1',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
  };
  const tasks: Promise<unknown>[] = [];
  const log = mock.method(console, 'log', () => {});
  const call = (path: string, body: object, cookie = '') => worker.fetch(new Request(`http://localhost/v1/auth/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost', cookie }, body: JSON.stringify(body),
  }), env as never, { waitUntil: (task) => { tasks.push(task); } });
  const check = await call('eligibility', { country: 'US', band: 16 });
  const res = await call('email-otp/send-verification-otp', { email: KNOWN, type: 'sign-in' }, check.headers.get('set-cookie')!.split(';')[0]);
  log.mock.restore();
  assert.equal(res.status, 200);
  assert.equal(tasks.length, 1);
});
