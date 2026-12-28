import { test } from 'node:test';
import { mailbox, register, registrationCookie } from './eligibility.ts';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { createAuth, type AuthConfig } from '../src/auth.ts';
import { d1Stores } from '../src/d1/index.ts';
import { memoryStores } from '../src/stores/index.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const BASE_URL = 'https://api.fly.example';
const TEST_SECRET = 'test-auth-secret-with-at-least-32-characters-0123456789';

const authConfig = (overrides: Partial<AuthConfig> = {}): AuthConfig => ({
  secret: TEST_SECRET,
  baseURL: BASE_URL,
  emailPassword: true,
  ...overrides,
});

/** Extracts cookie name=value pairs from Set-Cookie headers for subsequent requests. */
function cookieHeader(res: Response): string {
  const list = res.headers.getSetCookie?.() ?? [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

const jsonReq = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });

test('auth returns 503 auth_not_configured when omitted, without breaking health', async () => {
  const app = createApp({ stores: memoryStores(), allowedOrigins: [ORIGIN] });
  const res = await app.request('/v1/auth/get-session');
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: 'auth_not_configured' });
  assert.equal((await app.request('/v1/health')).status, 200);
});

const storeCases = [
  ['memory', () => {
    const stores = memoryStores();
    return { stores, readRawSessions: () => stores.auth.tables.session };
  }],
  ['D1', () => {
    const db = sqliteD1();
    const stores = d1Stores(db);
    return {
      stores,
      readRawSessions: () => db.raw.prepare('SELECT ipAddress, userAgent FROM "session"').all() as Record<string, unknown>[],
    };
  }],
] as const;

for (const [name, make] of storeCases) {
  test(`${name}: sign-up, get-session, IP/UA privacy, sign-out, sign-in, and delete-user`, async () => {
    const { stores, readRawSessions } = make();
    const { sent, sendEmail } = mailbox();
    const app = createApp({ stores, allowedOrigins: [ORIGIN], auth: authConfig({ sendEmail }) });

    const ok = await app.request(`${BASE_URL}/v1/auth/ok`);
    assert.equal(ok.status, 200);

    // Sign up with IP and User-Agent headers present
    const signUp = await register(app, sent, {
      name: 'Ace Pilot',
      email: 'ace@example.com',
      password: 'correct-horse-battery-staple',
      headers: {
        'cf-connecting-ip': '203.0.113.55',
        'x-forwarded-for': '203.0.113.55',
        'user-agent': 'Mozilla/5.0 PrivateBrowser/146',
      },
    });
    assert.equal(signUp.status, 200);
    const cookie = cookieHeader(signUp);
    assert.ok(cookie.length > 0);

    // Verify zero IP addresses and zero user agents stored
    const sessions = readRawSessions();
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].ipAddress, null);
    assert.equal(sessions[0].userAgent, null);

    // Authenticated get-session returns user and session
    const sessionRes = await app.request(`${BASE_URL}/v1/auth/get-session`, {
      headers: { cookie, origin: ORIGIN },
    });
    assert.equal(sessionRes.status, 200);
    const sessionBody = await sessionRes.json() as { user: { email: string; name: string }; session: { ipAddress: unknown } };
    assert.equal(sessionBody.user.email, 'ace@example.com');
    assert.equal(sessionBody.user.name, 'Ace Pilot');
    assert.equal(sessionBody.session.ipAddress, null);
    assert.equal(sessionRes.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(sessionRes.headers.get('access-control-allow-credentials'), 'true');

    // Sign out clears session
    const signOut = await app.request(jsonReq('/v1/auth/sign-out', {}, { cookie }));
    assert.equal(signOut.status, 200);
    const afterSignOut = await app.request(`${BASE_URL}/v1/auth/get-session`, { headers: { cookie } });
    assert.equal(await afterSignOut.json(), null);

    // Sign back in
    const signIn = await app.request(jsonReq('/v1/auth/sign-in/email', {
      email: 'ace@example.com',
      password: 'correct-horse-battery-staple',
    }, { 'cf-connecting-ip': '198.51.100.7', 'user-agent': 'AnotherUA/2' }));
    assert.equal(signIn.status, 200);
    const cookie2 = cookieHeader(signIn);
    assert.ok(cookie2.length > 0);

    const sessions2 = readRawSessions();
    assert.equal(sessions2.length, 1);
    assert.equal(sessions2[0].ipAddress, null);
    assert.equal(sessions2[0].userAgent, null);

    // The built-in immediate deletion route cannot bypass the grace period.
    const del = await app.request(jsonReq('/v1/auth/delete-user', {}, { cookie: cookie2 }));
    assert.equal(del.status, 404);
    const afterDel = await app.request(`${BASE_URL}/v1/auth/get-session`, { headers: { cookie: cookie2 } });
    assert.ok(await afterDel.json());
    assert.equal(readRawSessions().length, 1);
  });
}

test('Google OAuth social sign-in returns Google authorization URL with /v1/auth callback', async () => {
  const app = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: authConfig({
      emailPassword: false,
      google: { clientId: 'test-google-client-id', clientSecret: 'test-google-secret' },
    }),
  });

  const res = await app.request(jsonReq('/v1/auth/sign-in/social', {
    provider: 'google',
    callbackURL: ORIGIN,
  }));
  assert.equal(res.status, 200);
  const body = await res.json() as { url: string; redirect: boolean };
  assert.equal(body.redirect, true);
  const url = new URL(body.url);
  assert.equal(url.hostname, 'accounts.google.com');
  assert.equal(url.searchParams.get('client_id'), 'test-google-client-id');
  assert.equal(url.searchParams.get('redirect_uri'), `${BASE_URL}/v1/auth/callback/google`);
});

test('auth rate limit blocks POST /v1/auth/* while allowing GET get-session and health', async () => {
  const checked: string[] = [];
  const app = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: authConfig(),
    allowAuthRequest: async (req) => {
      checked.push(new URL(req.url).pathname);
      return false;
    },
  });

  const blocked = await app.request(jsonReq('/v1/auth/sign-in/email', {
    email: 'a@example.com',
    password: 'password1234',
  }));
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), { error: 'rate_limited' });
  assert.deepEqual(checked, ['/v1/auth/sign-in/email']);

  assert.equal((await app.request(`${BASE_URL}/v1/auth/get-session`)).status, 200);
  assert.equal((await app.request(`${BASE_URL}/v1/health`)).status, 200);
});

test('Google matching a verified email requires explicit linking and preserves identity', async () => {
  const stores = memoryStores();
  const { sent, sendEmail } = mailbox();
  const auth = createAuth(stores.auth, authConfig({
    trustedOrigins: [ORIGIN],
    google: { clientId: 'test', clientSecret: 'test' },
    sendEmail,
  }));
  const ctx = await auth.$context;
  const email = 'pilot@example.com';
  const login = await register({ request: req => auth.handler(req) }, sent, { email, name: 'Pilot' });
  const cookie = cookieHeader(login);
  const { user } = await login.json() as { user: { id: string } };
  await ctx.internalAdapter.updateUser(user.id, { handle: 'pilot01' });
  const provider = ctx.socialProviders[0];
  provider.validateAuthorizationCode = async () => ({ accessToken: 'test' });
  provider.getUserInfo = async () => ({
    user: { email, emailVerified: true, name: 'Other Name' }, data: { sub: 'google-id' },
  });

  const start = (link: boolean, cookie = '') => auth.handler(jsonReq(
    '/v1/auth/' + (link ? 'link-social' : 'sign-in/social'),
    { provider: 'google', callbackURL: ORIGIN, errorCallbackURL: ORIGIN + '/retry' },
    { cookie },
  ));
  async function callback(res: Response, cookie = '') {
    const { url } = await res.json() as { url: string };
    const state = new URL(url).searchParams.get('state')!;
    return auth.handler(new Request(BASE_URL + '/v1/auth/callback/google?code=test&state=' + encodeURIComponent(state), {
      headers: { cookie: [cookie, cookieHeader(res)].filter(Boolean).join('; ') },
    }));
  }
  const rejected = await callback(await start(false));
  assert.equal(rejected.headers.get('location'), ORIGIN + '/retry?error=account_not_linked');
  assert.equal(stores.auth.tables.account.length, 0);
  assert.equal(stores.auth.tables.session.length, 1);
  assert.equal((await start(true)).status, 401);

  const linked = await callback(await start(true, cookie), cookie);
  assert.equal(linked.headers.get('location'), ORIGIN);
  const accounts = await ctx.internalAdapter.findAccounts(user.id);
  assert.ok(accounts.some(a => a.providerId === 'google'));
  const returning = await callback(await start(false));
  assert.equal(returning.headers.get('location'), ORIGIN);
  assert.ok(cookieHeader(returning).includes('session_token'));
  const saved = await ctx.internalAdapter.findUserById(user.id);
  assert.equal(saved?.name, 'Pilot');
  assert.ok(saved && 'handle' in saved && saved.handle === 'pilot01');

  // A new Google identity has to pass the same check as email and Steam.
  provider.getUserInfo = async () => ({
    user: { email: 'new@example.com', emailVerified: true, name: 'New Pilot' }, data: { sub: 'new-google' },
  });
  const blocked = await callback(await start(false));
  assert.match(blocked.headers.get('location') ?? '', /retry\?error=/);
  assert.equal(stores.auth.tables.user.length, 1);
  const proof = await registrationCookie({ request: req => auth.handler(req) });
  assert.equal((await callback(await start(false), proof)).headers.get('location'), ORIGIN);
  assert.equal(stores.auth.tables.user.length, 2);
});

test('a reserved name at registration falls back to a neutral public name', async () => {
  const { sent, sendEmail } = mailbox();
  const app = createApp({ stores: memoryStores(), allowedOrigins: [ORIGIN], auth: authConfig({ sendEmail }) });
  const res = await register(app, sent, { name: 'Ｆ-light Staff', email: 'newpilot@example.com' });
  assert.equal(res.status, 200);
  assert.equal((await res.json() as { user: { name: string } }).user.name, 'Pilot');
});

test('registration needs a signed eligibility check and stores no age or residence', async () => {
  const stores = memoryStores();
  const { sent, sendEmail } = mailbox();
  const app = createApp({ stores, allowedOrigins: [ORIGIN], auth: authConfig({ sendEmail }) });
  const tryWith = (cookie: string) => register(app, sent, { name: 'Pilot', email: 'agecheck@example.com', cookie });
  const denied = await app.request(jsonReq('/v1/auth/eligibility', { country: 'DE', band: 15 }));
  assert.deepEqual(await denied.json(), { eligible: false });
  assert.equal((await tryWith(cookieHeader(denied))).status, 400);
  assert.equal((await tryWith('')).status, 400);
  const cookie = await registrationCookie(app);
  assert.equal((await tryWith(cookie + 'x')).status, 400);
  assert.equal(sent.length, 0);
  assert.equal(stores.auth.tables.user.length, 0);
  assert.equal((await tryWith(cookie)).status, 200);
  const row = stores.auth.tables.user[0];
  assert.ok(!('country' in row || 'band' in row));
});

test('nobody registers with a password alone, and asking tells nothing about an address', async () => {
  const stores = memoryStores();
  const { sent, sendEmail } = mailbox();
  const app = createApp({ stores, allowedOrigins: [ORIGIN], auth: authConfig({ sendEmail }) });
  await register(app, sent, { email: 'known@example.com' });
  for (const email of ['known@example.com', 'new@example.com']) {
    const res = await app.request(jsonReq('/v1/auth/sign-up/email', {
      name: 'Pilot', email, password: 'test-password-123',
    }, { cookie: await registrationCookie(app) }));
    assert.equal(res.status, 404);
  }
  assert.equal(stores.auth.tables.user.length, 1);
});
