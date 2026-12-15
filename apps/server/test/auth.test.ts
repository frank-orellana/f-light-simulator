import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import type { AuthConfig } from '../src/auth.ts';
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
    const app = createApp({ stores, allowedOrigins: [ORIGIN], auth: authConfig() });

    const ok = await app.request(`${BASE_URL}/v1/auth/ok`);
    assert.equal(ok.status, 200);

    // Sign up with IP and User-Agent headers present
    const signUp = await app.request(jsonReq('/v1/auth/sign-up/email', {
      name: 'Ace Pilot',
      email: 'ace@example.com',
      password: 'correct-horse-battery-staple',
    }, {
      'cf-connecting-ip': '203.0.113.55',
      'x-forwarded-for': '203.0.113.55',
      'user-agent': 'Mozilla/5.0 PrivateBrowser/146',
    }));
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

    // Delete user removes user and sessions
    const del = await app.request(jsonReq('/v1/auth/delete-user', {}, { cookie: cookie2 }));
    assert.equal(del.status, 200);
    const afterDel = await app.request(`${BASE_URL}/v1/auth/get-session`, { headers: { cookie: cookie2 } });
    assert.equal(await afterDel.json(), null);
    assert.equal(readRawSessions().length, 0);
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
