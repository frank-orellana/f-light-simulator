// Google and Steam from the installed apps: the system's browser proves who the player is, and
// only the app that asked can turn that into a session.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { appSignInUrl, readAppReturn } from '@f-light/core/appSignIn';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import { STEAM_OPENID_URL } from '../src/steamPlugin.ts';
import { sqliteD1 } from './sqliteD1.ts';

const WEB = 'https://fly.example';
const APP = 'flight://game';
const API = 'https://api.fly.example';
const APP_ID = 'com.flightsimulator.flight.dev';
const STEAM_ID = '76561198000000001';

type Provider = 'google' | 'steam';
type Json = Record<string, unknown>;
const random = () => randomBytes(32).toString('base64url');
const cookiesOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

// Google's token address, answered here: `googleUser` is who chose their account there.
let googleUser = { sub: 'google-1', email: 'amelia@example.com', email_verified: true, name: 'Amelia' };
let googleAsked: URLSearchParams | undefined;
const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), 'https://oauth2.googleapis.com/token');
    googleAsked = new URLSearchParams(String(init?.body));
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return Response.json({ access_token: 'google-access', refresh_token: 'google-refresh', token_type: 'Bearer', expires_in: 3600, id_token: `${part({ alg: 'RS256' })}.${part(googleUser)}.sig` });
  };
});
after(() => { globalThis.fetch = realFetch; });

function server() {
  const db = sqliteD1();
  const app = createApp({
    stores: d1Stores(db), allowedOrigins: [WEB], appOrigins: [APP],
    auth: {
      secret: 'test-auth-secret-with-at-least-32-characters-0123456789', baseURL: API,
      google: { clientId: 'google-client', clientSecret: 'google-secret' },
      steam: { fetch: async () => new Response('ns:http://specs.openid.net/auth/2.0\nis_valid:true\n') },
    },
  });
  const get = async (url: string, headers: Record<string, string> = {}) => app.request(new Request(url, { headers }));
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}, origin: string | null = APP) =>
    app.request(new Request(`${API}${path}`, {
      method: 'POST', body: JSON.stringify(body), headers: { ...(origin ? { origin } : {}), 'content-type': 'application/json', ...headers },
    }));
  const count = (table: string) => (db.raw.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number }).n;

  /** What the app keeps and what it opens in the browser. */
  const attempt = (provider: Provider) => {
    const verifier = random();
    const state = random();
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return { verifier, state, url: appSignInUrl(API, APP_ID, { provider, challenge, state }) };
  };
  /** The browser's part up to the provider's answer: the address it comes back to, and its cookie. */
  const atProvider = async (url: string, answer: 'yes' | 'cancel' = 'yes', steamId = STEAM_ID) => {
    const start = await get(url);
    assert.equal(start.status, 302);
    const page = new URL(start.headers.get('location')!);
    const back = new URL(page.searchParams.get('openid.return_to') ?? page.searchParams.get('redirect_uri')!);
    if (page.href.startsWith(STEAM_OPENID_URL)) {
      const claimed = `https://steamcommunity.com/openid/id/${steamId}`;
      const fields = answer === 'cancel' ? { mode: 'cancel' } : {
        mode: 'id_res', op_endpoint: STEAM_OPENID_URL, claimed_id: claimed, identity: claimed, return_to: back.href,
        response_nonce: 'n', assoc_handle: 'a', sig: 's', signed: 'op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
      };
      for (const [name, value] of Object.entries(fields)) back.searchParams.set(`openid.${name}`, value);
    } else {
      assert.equal(page.origin, 'https://accounts.google.com');
      assert.equal(page.searchParams.get('prompt'), 'select_account');
      back.searchParams.set('state', page.searchParams.get('state')!);
      if (answer === 'cancel') back.searchParams.set('error', 'access_denied'); else back.searchParams.set('code', 'google-code');
    }
    return { back: back.href, cookie: cookiesOf(start) };
  };
  /** The address of the app that a page sends the browser to. */
  const appAddress = async (res: Response) => {
    const html = await res.text();
    return /location\.replace\("([^"]+)"\)/.exec(html)?.[1] ?? null;
  };
  /** The whole browser part; answers the code. */
  const browse = async (url: string, steamId?: string) => {
    const { back, cookie } = await atProvider(url, 'yes', steamId);
    const res = await get(back, { cookie });
    assert.equal(res.status, 200);
    const address = await appAddress(res);
    assert.ok(address?.startsWith(`${APP_ID}://sign-in?`));
    const answer = readAppReturn(address!);
    assert.ok(answer && 'code' in answer);
    return { ...answer, res };
  };
  /** A player signs in from the app. */
  const signIn = async (provider: Provider, steamId?: string) => {
    const { url, verifier } = attempt(provider);
    const { code } = await browse(url, steamId);
    const res = await post('/v1/auth/app/session', { code, verifier });
    assert.equal(res.status, 200);
    const token = res.headers.get('set-auth-token');
    assert.ok(token);
    const { user } = await res.json() as { user: { id: string; name: string } };
    return { token, user };
  };
  const providersOf = async (token: string) => {
    const res = await get(`${API}/v1/auth/list-accounts`, { origin: APP, ...bearer(token) });
    return (await res.json() as { providerId: string }[]).map((a) => a.providerId).sort();
  };
  return { db, get, post, count, attempt, atProvider, appAddress, browse, signIn, providersOf };
}

const failure = async (res: Response) => [res.status, (await res.json() as Json).message];

for (const provider of ['google', 'steam'] as const) {
  test(`${provider}: a new player signs in, the browser gets no session, and comes back as the same player`, async () => {
    const s = server();
    const { url, state, verifier } = s.attempt(provider);
    const { code, state: returned, res: page } = await s.browse(url);
    assert.equal(returned, state);
    // The browser has not signed in, and holds nothing afterwards.
    assert.equal(s.count('session'), 0);
    assert.equal(s.count('user'), 0);
    assert.ok(page.headers.getSetCookie().every((c) => /^f_light_app_sign_in=;/.test(c) && /Max-Age=0/i.test(c)));
    assert.equal(page.headers.getSetCookie().length, 1);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    // Neither the code nor anything of Google's is stored readably.
    const stored = JSON.stringify(s.db.raw.prepare('SELECT * FROM "verification"').all());
    assert.ok(!stored.includes(code) && !stored.includes('google-access'));

    const res = await s.post('/v1/auth/app/session', { code, verifier });
    assert.equal(res.status, 200);
    const token = res.headers.get('set-auth-token')!;
    const text = await res.text();
    assert.ok(!text.includes(token.split('.')[0]), 'the token is only in its header');
    const { user } = JSON.parse(text) as { user: { id: string } };
    const me = await s.get(`${API}/v1/auth/get-session`, { origin: APP, ...bearer(token) });
    assert.equal((await me.json() as { user: { id: string } }).user.id, user.id);
    assert.deepEqual(await s.providersOf(token), [provider]);
    if (provider === 'google') {
      assert.equal(googleAsked?.get('redirect_uri'), `${API}/v1/auth/app/callback/google`);
      assert.ok(googleAsked?.get('code_verifier'));
    }

    const again = s.attempt(provider);
    const back = await s.browse(again.url);
    const second = await s.post('/v1/auth/app/session', { code: back.code, verifier: again.verifier });
    assert.equal((await second.json() as { user: { id: string } }).user.id, user.id);
    assert.equal(s.count('user'), 1);
  });

  test(`${provider}: cancelling there tells the app so, with no code`, async () => {
    const s = server();
    const { url, state } = s.attempt(provider);
    const { back, cookie } = await s.atProvider(url, 'cancel');
    const res = await s.get(back, { cookie });
    assert.deepEqual(readAppReturn((await s.appAddress(res))!), { state, error: 'cancelled' });
  });
}

test('a code works once, within two minutes, and only with its own verifier', async (t) => {
  const s = server();
  const swap = (code: string, verifier: string) => s.post('/v1/auth/app/session', { code, verifier });

  const used = s.attempt('steam');
  const { code } = await s.browse(used.url);
  assert.equal((await swap(code, used.verifier)).status, 200);
  assert.deepEqual(await failure(await swap(code, used.verifier)), [400, 'expired_app_sign_in']);

  // A wrong verifier also spends the code.
  const guessed = s.attempt('steam');
  const stolen = await s.browse(guessed.url);
  assert.deepEqual(await failure(await swap(stolen.code, random())), [400, 'expired_app_sign_in']);
  assert.deepEqual(await failure(await swap(stolen.code, guessed.verifier)), [400, 'expired_app_sign_in']);

  const slow = s.attempt('steam');
  const late = await s.browse(slow.url);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 121_000 });
  assert.deepEqual(await failure(await swap(late.code, slow.verifier)), [400, 'expired_app_sign_in']);
  assert.equal(s.count('session'), 1);
});

test('the website and callers without an origin cannot swap a code, and do not spend it', async () => {
  const s = server();
  const { url, verifier } = s.attempt('steam');
  const { code } = await s.browse(url);
  for (const origin of [WEB, null, 'https://evil.example']) {
    const res = await s.post('/v1/auth/app/session', { code, verifier }, {}, origin);
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('set-auth-token'), null);
  }
  assert.equal((await s.post('/v1/auth/app/session', { code, verifier })).status, 200);
});

test('the browser is only sent to an app on the list, and only for a well-formed start', async () => {
  const s = server();
  const { url } = s.attempt('steam');
  const withParam = (name: string, value: string) => {
    const changed = new URL(url);
    changed.searchParams.set(name, value);
    return changed.href;
  };
  for (const [name, value] of [['app', 'https://evil.example'], ['app', 'evil'], ['app', `${APP_ID}://x`], ['challenge', 'short'], ['state', 'a"b'], ['provider', 'github']]) {
    const res = await s.get(withParam(name, value));
    assert.ok(res.status === 400 || res.status === 404, `${name}=${value}`);
    assert.equal(res.headers.get('location'), null);
  }
  // Addresses added to the request change nothing.
  const { back, cookie } = await s.atProvider(`${url}&callbackURL=https://evil.example&redirect_uri=evil://x`);
  assert.ok((await s.appAddress(await s.get(`${back}&callbackURL=evil://x`, { cookie })))?.startsWith(`${APP_ID}://sign-in?`));
});

test("another browser's answer, a wrong state and a repeated one go nowhere", async () => {
  const s = server();
  const { url } = s.attempt('google');
  const { back, cookie } = await s.atProvider(url);
  const other = await s.atProvider(s.attempt('google').url);
  const stale = async (address: string, headers = {}) => {
    const res = await s.get(address, headers);
    assert.equal(res.status, 400);
    assert.equal(await s.appAddress(res), null);
  };
  await stale(back); // no cookie: someone sent this link
  await stale(back, { cookie: other.cookie });
  const changed = new URL(back);
  changed.searchParams.set('state', random());
  await stale(changed.href, { cookie });
  assert.equal((await s.get(back, { cookie })).status, 200);
  await stale(back, { cookie });
});

test('linking needs the session of the player who asked, and never takes an account from another', async () => {
  const s = server();
  const { token, user } = await s.signIn('google');
  const link = async (as: string | null, id: string, steamId: string) => {
    const { url, verifier } = s.attempt('steam');
    const { code } = await s.browse(url, steamId);
    return s.post('/v1/auth/app/session', { code, verifier, link: id }, as ? bearer(as) : {});
  };
  assert.equal((await link(null, user.id, STEAM_ID)).status, 401);
  // Signed in to another account meanwhile.
  const other = await s.signIn('steam', '76561198000000002');
  assert.equal((await link(other.token, user.id, STEAM_ID)).status, 401);
  assert.deepEqual(await s.providersOf(token), ['google']);
  assert.deepEqual(await failure(await link(token, user.id, '76561198000000002')), [409, 'steam_already_linked']);

  const linked = await link(token, user.id, STEAM_ID);
  assert.equal(linked.status, 200);
  assert.deepEqual(await s.providersOf(token), ['google', 'steam']);
  assert.equal((await s.signIn('steam')).user.id, user.id);
  assert.equal(s.count('user'), 2);
});

test('linking Google keeps the rules of the website: the same email, and nobody else has it', async () => {
  const s = server();
  const { token, user } = await s.signIn('steam');
  const linkGoogle = async () => {
    const { url, verifier } = s.attempt('google');
    const { code } = await s.browse(url);
    return s.post('/v1/auth/app/session', { code, verifier, link: user.id }, bearer(token));
  };
  assert.deepEqual(await failure(await linkGoogle()), [409, 'email_does_not_match']);
  s.db.raw.prepare('UPDATE "user" SET email = ? WHERE id = ?').run(googleUser.email, user.id);
  // Signing in never attaches it by its email alone.
  const { url, verifier } = s.attempt('google');
  const { code } = await s.browse(url);
  assert.deepEqual(await failure(await s.post('/v1/auth/app/session', { code, verifier })), [409, 'account_not_linked']);
  assert.equal((await linkGoogle()).status, 200);
  assert.deepEqual(await s.providersOf(token), ['google', 'steam']);
});

/** Google's part on the website: from the page's request to the redirect after Google's answer. */
async function onWebsite(s: ReturnType<typeof server>, path: 'sign-in/social' | 'link-social', cookie = '') {
  const start = await s.post(`/v1/auth/${path}`, { provider: 'google', callbackURL: WEB, errorCallbackURL: `${WEB}/retry` }, { cookie }, WEB);
  assert.equal(start.status, 200);
  const state = new URL((await start.json() as { url: string }).url).searchParams.get('state')!;
  const back = await s.get(`${API}/v1/auth/callback/google?code=google-code&state=${encodeURIComponent(state)}`,
    { cookie: [cookie, cookiesOf(start)].filter(Boolean).join('; ') });
  assert.equal(back.headers.get('location'), WEB);
  return cookiesOf(back).split('; ').filter((c) => c.includes('session_token')).join('; ');
}

test('a new player from Google starts as Pilot, and keeps the name they choose', async () => {
  for (const signIn of [
    (s: ReturnType<typeof server>) => onWebsite(s, 'sign-in/social'),
    (s: ReturnType<typeof server>) => s.signIn('google'),
  ]) {
    const s = server();
    const name = () => (s.db.raw.prepare('SELECT name FROM "user"').get() as { name: string }).name;
    await signIn(s);
    assert.equal(name(), 'Pilot');
    s.db.raw.prepare('UPDATE "user" SET name = ?').run('Sky Fox');
    await signIn(s);
    assert.equal(s.count('user'), 1);
    assert.equal(name(), 'Sky Fox');
  }
});

test('Google\'s tokens are never stored: signing in, again, or linking, on the website and in the app', async () => {
  const s = server();
  const kept = () => s.db.raw.prepare(`SELECT "providerId", "accessToken", "refreshToken", "idToken", "accessTokenExpiresAt",
    "refreshTokenExpiresAt" FROM "account" WHERE "providerId" = 'google'`).all().map((row) => ({ ...row }));
  const none = [{ providerId: 'google', accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null }];
  const cookie = await onWebsite(s, 'sign-in/social');
  assert.deepEqual(kept(), none);
  await onWebsite(s, 'sign-in/social');
  await s.signIn('google');
  await onWebsite(s, 'link-social', cookie);
  assert.deepEqual(kept(), none);

  // Linked, in the app, to a player who has none yet.
  const linking = server();
  const steam = await linking.signIn('steam');
  linking.db.raw.prepare('UPDATE "user" SET email = ? WHERE id = ?').run(googleUser.email, steam.user.id);
  const { url, verifier } = linking.attempt('google');
  const { code } = await linking.browse(url);
  assert.equal((await linking.post('/v1/auth/app/session', { code, verifier, link: steam.user.id }, bearer(steam.token))).status, 200);
  const row = linking.db.raw.prepare(`SELECT * FROM "account" WHERE "providerId" = 'google'`).get();
  assert.ok(row && !JSON.stringify(row).includes('google-access') && row.idToken === null && row.accessTokenExpiresAt === null);
  // Unlinking needs no token either.
  const unlinked = await linking.post('/v1/auth/unlink-account', { accountId: row.id }, bearer(steam.token));
  assert.equal(unlinked.status, 200);
  assert.deepEqual(await linking.providersOf(steam.token), ['steam']);
});

test('the migration clears the tokens stored before, and leaves the password', () => {
  const { raw } = sqliteD1();
  const now = new Date().toISOString();
  raw.prepare('INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)').run('u', 'Pilot', 'a@example.com', now, now);
  raw.prepare(`INSERT INTO "account" (id, "accountId", "providerId", "userId", "accessToken", "refreshToken", "idToken",
    "accessTokenExpiresAt", "refreshTokenExpiresAt", password, "createdAt", "updatedAt") VALUES ('a', 'g', 'google', 'u', 'x', 'x', 'x', ?, ?, 'hash', ?, ?)`).run(now, now, now, now);
  raw.exec(readFileSync(new URL('../migrations/0014_no_provider_tokens.sql', import.meta.url), 'utf8'));
  const row = raw.prepare('SELECT * FROM "account"').get()!;
  assert.deepEqual([row.accessToken, row.refreshToken, row.idToken, row.accessTokenExpiresAt, row.refreshTokenExpiresAt], [null, null, null, null, null]);
  assert.equal(row.password, 'hash');
});

test('linking Google keeps the player\'s name', async () => {
  const s = server();
  const { user } = await s.signIn('steam');
  s.db.raw.prepare('UPDATE "user" SET email = ?, name = ? WHERE id = ?').run(googleUser.email, 'Sky Fox', user.id);
  const { url, verifier } = s.attempt('google');
  const { code } = await s.browse(url);
  const { token } = await s.signIn('steam');
  assert.equal((await s.post('/v1/auth/app/session', { code, verifier, link: user.id }, bearer(token))).status, 200);
  assert.equal((s.db.raw.prepare('SELECT name FROM "user"').get() as { name: string }).name, 'Sky Fox');
});
