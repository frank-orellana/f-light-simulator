// Signing in from the installed apps: a bearer token for them alone, and the website's cookie as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import type { EmailMessage } from '../src/email.ts';
import { sqliteD1 } from './sqliteD1.ts';

const WEB = 'https://fly.example';
const APP = 'https://localhost';
const API = 'https://api.fly.example';
const EMAIL = 'pilot@example.com';
const PASSWORD = 'correct-horse-battery-staple';

type Headers_ = Record<string, string>;

function server() {
  const mails: EmailMessage[] = [];
  const db = sqliteD1();
  const app = createApp({
    stores: d1Stores(db), allowedOrigins: [WEB], appOrigins: [APP],
    auth: {
      secret: 'test-auth-secret-with-at-least-32-characters-0123456789', baseURL: API,
      async sendEmail(mail) { mails.push(mail); },
    },
  });
  const call = async (origin: string | null, method: string, path: string, body?: unknown, headers: Headers_ = {}) =>
    app.request(new Request(`${API}${path}`, {
      method,
      headers: { ...(origin ? { origin } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
  const sessions = () => db.raw.prepare('SELECT count(*) AS n FROM "session"').get() as { n: number };
  /** The code of the last mail: its only group of six digits. */
  const code = () => /\b\d{6}\b/.exec(mails.at(-1)!.text)![0];
  return { call, code, sessions };
}
type Server = ReturnType<typeof server>;

const ELIGIBLE = { country: 'US', band: 16 };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const cookiesOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

/** A new player signs in from the app with an email code; answers the token. */
async function appSignIn({ call, code }: Server): Promise<string> {
  const check = await call(APP, 'POST', '/v1/auth/eligibility', ELIGIBLE);
  const { proof } = await check.json() as { proof: string };
  assert.ok(proof);
  const send = await call(APP, 'POST', '/v1/auth/email-otp/send-verification-otp', { email: EMAIL, type: 'sign-in' }, { 'x-registration-proof': proof });
  assert.equal(send.status, 200);
  const res = await call(APP, 'POST', '/v1/auth/sign-in/email-otp', { email: EMAIL, otp: code() }, { 'x-registration-proof': proof });
  assert.equal(res.status, 200);
  const token = res.headers.get('set-auth-token');
  assert.ok(token);
  assert.match(res.headers.get('access-control-expose-headers') ?? '', /set-auth-token/);
  return token;
}

const userOf = async (res: Response) => (await res.json() as { user: { email: string } } | null)?.user.email;

test('the app signs in with a code, uses its token without a cookie, and sign-out revokes it', async () => {
  const s = server();
  const token = await appSignIn(s);
  assert.equal(await userOf(await s.call(APP, 'GET', '/v1/auth/get-session', undefined, bearer(token))), EMAIL);
  const profile = await s.call(APP, 'GET', '/v1/profile', undefined, bearer(token));
  assert.notEqual(profile.status, 401);
  assert.equal((await s.call(APP, 'GET', '/v1/profile')).status, 401);

  assert.equal((await s.call(APP, 'POST', '/v1/auth/sign-out', {}, bearer(token))).status, 200);
  assert.equal(s.sessions().n, 0);
  assert.equal(await (await s.call(APP, 'GET', '/v1/auth/get-session', undefined, bearer(token))).json(), null);
  assert.equal((await s.call(APP, 'GET', '/v1/profile', undefined, bearer(token))).status, 401);
});

test('a password sign-in and a changed password give the app a token too', async () => {
  const s = server();
  const { proof } = await (await s.call(APP, 'POST', '/v1/auth/eligibility', ELIGIBLE)).json() as { proof: string };
  assert.equal((await s.call(APP, 'POST', '/v1/auth/sign-up/email', { name: 'Ace', email: EMAIL, password: PASSWORD }, { 'x-registration-proof': proof })).status, 200);
  const signIn = await s.call(APP, 'POST', '/v1/auth/sign-in/email', { email: EMAIL, password: PASSWORD });
  const old = signIn.headers.get('set-auth-token')!;
  const change = await s.call(APP, 'POST', '/v1/auth/change-password',
    { currentPassword: PASSWORD, newPassword: `${PASSWORD}-2`, revokeOtherSessions: true }, bearer(old));
  assert.equal(change.status, 200);
  const next = change.headers.get('set-auth-token');
  assert.ok(next && next !== old);
  assert.equal(await userOf(await s.call(APP, 'GET', '/v1/auth/get-session', undefined, bearer(next))), EMAIL);
  assert.equal(await (await s.call(APP, 'GET', '/v1/auth/get-session', undefined, bearer(old))).json(), null);
});

test('a token tampered with, or without its signature, is refused', async () => {
  const s = server();
  const token = await appSignIn(s);
  const [raw, signature] = decodeURIComponent(token).split('.');
  const other = raw.startsWith('A') ? `B${raw.slice(1)}` : `A${raw.slice(1)}`;
  for (const bad of [raw, `${other}.${signature}`, `${raw}.${signature.slice(0, -6)}AAAAA=`, `${raw}.`, 'x.y', '']) {
    const res = await s.call(APP, 'GET', '/v1/auth/get-session', undefined, bearer(bad));
    assert.equal(await res.json(), null, `accepted: ${bad.replace(raw, 'RAW')}`);
    assert.equal((await s.call(APP, 'GET', '/v1/profile', undefined, bearer(bad))).status, 401);
  }
});

test('the website, any other origin and none get no token, no proof and no exposed header', async () => {
  const s = server();
  await appSignIn(s);
  for (const origin of [WEB, 'https://localhost:5173', 'http://localhost', 'https://evil.example', null]) {
    const check = await s.call(origin, 'POST', '/v1/auth/eligibility', ELIGIBLE);
    if (check.ok) assert.deepEqual(await check.json(), { eligible: true });
    await s.call(WEB, 'POST', '/v1/auth/email-otp/send-verification-otp', { email: EMAIL, type: 'sign-in' });
    const res = await s.call(origin, 'POST', '/v1/auth/sign-in/email-otp', { email: EMAIL, otp: s.code() });
    for (const answer of [check, res]) {
      assert.equal(answer.headers.get('set-auth-token'), null, `${origin}`);
      assert.equal(answer.headers.get('access-control-expose-headers'), null, `${origin}`);
    }
    if (origin !== WEB) continue;
    // The website's cookie, as before: HTTP-only, and enough by itself.
    assert.equal(res.status, 200);
    const session = res.headers.getSetCookie().find((c) => c.includes('session_token'))!;
    assert.match(session, /HttpOnly/i);
    assert.match(session, /SameSite=Lax/i);
    const again = await s.call(WEB, 'GET', '/v1/auth/get-session', undefined, { cookie: cookiesOf(res) });
    assert.equal(again.headers.get('set-auth-token'), null);
    assert.equal(await userOf(again), EMAIL);
  }
});

test("a page at the app's origin cannot use the website's cookie, nor turn it into a token", async () => {
  const s = server();
  await appSignIn(s);
  await s.call(WEB, 'POST', '/v1/auth/email-otp/send-verification-otp', { email: EMAIL, type: 'sign-in' });
  const cookie = cookiesOf(await s.call(WEB, 'POST', '/v1/auth/sign-in/email-otp', { email: EMAIL, otp: s.code() }));
  assert.equal(await userOf(await s.call(WEB, 'GET', '/v1/auth/get-session', undefined, { cookie })), EMAIL);

  const stolen = await s.call(APP, 'GET', '/v1/auth/get-session', undefined, { cookie });
  assert.equal(await stolen.json(), null);
  assert.equal(stolen.headers.get('set-auth-token'), null);
  assert.equal((await s.call(APP, 'GET', '/v1/profile', undefined, { cookie })).status, 401);
  // The proof's header carries a proof, never another cookie.
  const smuggled = await s.call(APP, 'GET', '/v1/auth/get-session', undefined, { 'x-registration-proof': `1; ${cookie}` });
  assert.equal(await smuggled.json(), null);
});

test('CORS: the app may send its token but no cookies; other origins gain nothing', async () => {
  const s = server();
  const ask = (origin: string) => s.call(origin, 'OPTIONS', '/v1/profile', undefined,
    { 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization,content-type' });
  const app = await ask(APP);
  assert.equal(app.headers.get('access-control-allow-origin'), APP);
  assert.equal(app.headers.get('access-control-allow-credentials'), null);
  assert.match(app.headers.get('access-control-allow-headers')!, /Authorization/);
  const web = await ask(WEB);
  assert.equal(web.headers.get('access-control-allow-origin'), WEB);
  assert.equal(web.headers.get('access-control-allow-credentials'), 'true');
  assert.doesNotMatch(web.headers.get('access-control-allow-headers')!, /Proof/);
  for (const origin of ['http://localhost', 'https://localhost:8443', 'https://evil.example', 'null']) {
    assert.equal((await ask(origin)).headers.get('access-control-allow-origin'), null, origin);
  }
});

test('a new account from the app still needs its proof', async () => {
  const s = server();
  const check = await s.call(APP, 'POST', '/v1/auth/eligibility', ELIGIBLE);
  const { proof } = await check.json() as { proof: string };
  await s.call(APP, 'POST', '/v1/auth/email-otp/send-verification-otp', { email: EMAIL, type: 'sign-in' }, { 'x-registration-proof': proof });
  const res = await s.call(APP, 'POST', '/v1/auth/sign-in/email-otp', { email: EMAIL, otp: s.code() }, { 'x-registration-proof': '9999999999999.forged' });
  assert.equal(res.status, 403);
  assert.equal(s.sessions().n, 0);
});
