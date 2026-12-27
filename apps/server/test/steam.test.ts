import { test } from 'node:test';
import { STEAM_TICKET_IDENTITY } from '@f-light/core/gameAccount';
import { registrationCookie } from './eligibility.ts';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import { STEAM_API_URL, STEAM_OPENID_URL } from '../src/steamPlugin.ts';
import { memoryStores } from '../src/stores/index.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const BASE_URL = 'https://api.fly.example';
const TEST_SECRET = 'test-auth-secret-with-at-least-32-characters-0123456789';
const STEAM_ID = '76561198012345678';

function cookieHeader(res: Response): string {
  const list = res.headers.getSetCookie?.() ?? [];
  return list.map((c) => c.split(';')[0]).filter((pair) => !pair.endsWith('=')).join('; ');
}

function mockSteamFetch(options: {
  openIdValid?: boolean;
  persona?: string;
  avatar?: string;
  ticketResult?: 'OK' | 'FAIL';
  vacbanned?: boolean;
} = {}): typeof fetch {
  const {
    openIdValid = true,
    persona = 'MaverickRC',
    avatar = 'https://avatars.steamstatic.com/maverick_full.jpg',
    ticketResult = 'OK',
    vacbanned = false,
  } = options;

  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === STEAM_OPENID_URL && init?.method === 'POST') {
      const body = String(init.body ?? '');
      assert.ok(body.includes('openid.mode=check_authentication'));
      return new Response(`ns:http://specs.openid.net/auth/2.0\nis_valid:${openIdValid ? 'true' : 'false'}\n`, {
        status: 200,
      });
    }
    if (url.startsWith(`${STEAM_API_URL}/ISteamUser/GetPlayerSummaries/v2/`)) {
      return Response.json({
        response: {
          players: [{ steamid: STEAM_ID, personaname: persona, avatarfull: avatar }],
        },
      });
    }
    if (url.startsWith(`${STEAM_API_URL}/ISteamUserAuth/AuthenticateUserTicket/v1/`)) {
      // Steam is asked for our identity, never the caller's.
      assert.equal(new URL(url).searchParams.get('identity'), STEAM_TICKET_IDENTITY);
      if (ticketResult !== 'OK') {
        return Response.json({ response: { error: { errorcode: 101, errordesc: 'Invalid ticket' } } });
      }
      return Response.json({
        response: {
          params: { result: 'OK', steamid: STEAM_ID, vacbanned, publisherbanned: false },
        },
      });
    }
    throw new Error(`Unexpected fetch URL in Steam test: ${url}`);
  };
}

function openIdCallbackUrl(returnTo: string, steamId = STEAM_ID): string {
  const url = new URL(returnTo);
  url.searchParams.set('openid.ns', 'http://specs.openid.net/auth/2.0');
  url.searchParams.set('openid.mode', 'id_res');
  url.searchParams.set('openid.op_endpoint', STEAM_OPENID_URL);
  url.searchParams.set('openid.claimed_id', `https://steamcommunity.com/openid/id/${steamId}`);
  url.searchParams.set('openid.identity', `https://steamcommunity.com/openid/id/${steamId}`);
  url.searchParams.set('openid.return_to', returnTo);
  url.searchParams.set('openid.response_nonce', '2026-12-15T12:00:00Zabc');
  url.searchParams.set('openid.assoc_handle', '1234567890');
  url.searchParams.set('openid.signed', 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle');
  url.searchParams.set('openid.sig', 'dummy-sig');
  return url.toString();
}

const storeCases = [
  ['memory', () => memoryStores()],
  ['D1', () => d1Stores(sqliteD1())],
] as const;

for (const [name, make] of storeCases) {
  test(`${name}: Steam OpenID 2.0 signs in, fetches persona, reuses user, and rejects replay`, async () => {
    const app = createApp({
      stores: make(),
      allowedOrigins: [ORIGIN],
      auth: {
        secret: TEST_SECRET,
        baseURL: BASE_URL,
        steam: { webApiKey: 'test-steam-key', fetch: mockSteamFetch() },
      },
    });

    // 1. Start redirects to Steam OpenID with return_to and sets state cookie
    const start = await app.request(`${BASE_URL}/v1/auth/steam/start?callbackURL=${encodeURIComponent(`${ORIGIN}/account`)}`);
    assert.equal(start.status, 302);
    const steamRedirect = new URL(start.headers.get('location')!);
    assert.equal(`${steamRedirect.origin}${steamRedirect.pathname}`, STEAM_OPENID_URL);
    assert.equal(steamRedirect.searchParams.get('openid.mode'), 'checkid_setup');
    const returnTo = steamRedirect.searchParams.get('openid.return_to')!;
    const stateCookie = cookieHeader(start);
    assert.ok(stateCookie.includes('f_light_steam_state='));

    // 2. Callback verifies with Steam, creates user + session cookie, redirects to callbackURL
    const callbackUrl = openIdCallbackUrl(returnTo);
    const cb = await app.request(callbackUrl, {
      headers: { cookie: stateCookie + '; ' + await registrationCookie(app), 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'SecretUA' },
    });
    assert.equal(cb.status, 302);
    assert.equal(cb.headers.get('location'), `${ORIGIN}/account`);
    const sessionCookie = cookieHeader(cb);
    assert.ok(sessionCookie.length > 0);

    const sessionRes = await app.request(`${BASE_URL}/v1/auth/get-session`, { headers: { cookie: sessionCookie } });
    const sessionBody = await sessionRes.json() as { user: { id: string; name: string; image: string; email: string } };
    assert.equal(sessionBody.user.name, 'MaverickRC');
    assert.equal(sessionBody.user.image, 'https://avatars.steamstatic.com/maverick_full.jpg');
    assert.equal(sessionBody.user.email, `steam-${STEAM_ID}@steam.invalid`);

    // 3. Replaying the exact callback URL fails because state was consumed
    const replay = await app.request(callbackUrl, { headers: { cookie: stateCookie } });
    assert.equal(replay.status, 400);

    // 4. Signing in again reuses the exact same user
    const start2 = await app.request(`${BASE_URL}/v1/auth/steam/start`);
    const returnTo2 = new URL(start2.headers.get('location')!).searchParams.get('openid.return_to')!;
    const cb2 = await app.request(openIdCallbackUrl(returnTo2), { headers: { cookie: cookieHeader(start2) } });
    assert.equal(cb2.status, 302);
    const sessionRes2 = await app.request(`${BASE_URL}/v1/auth/get-session`, { headers: { cookie: cookieHeader(cb2) } });
    const sessionBody2 = await sessionRes2.json() as { user: { id: string } };
    assert.equal(sessionBody2.user.id, sessionBody.user.id);
  });
}

test('Steam OpenID rejects untrusted callbackURL, bad state, and invalid Steam signature', async () => {
  const app = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: {
      secret: TEST_SECRET,
      baseURL: BASE_URL,
      steam: { fetch: mockSteamFetch({ openIdValid: false }) },
    },
  });

  const openRedirect = await app.request(`${BASE_URL}/v1/auth/steam/start?callbackURL=https://evil.example/phish`);
  assert.equal(openRedirect.status, 400);

  const start = await app.request(`${BASE_URL}/v1/auth/steam/start`);
  const returnTo = new URL(start.headers.get('location')!).searchParams.get('openid.return_to')!;
  const stateCookie = cookieHeader(start);

  const noCookie = await app.request(openIdCallbackUrl(returnTo));
  assert.equal(noCookie.status, 400);

  const invalidSig = await app.request(openIdCallbackUrl(returnTo), { headers: { cookie: stateCookie } });
  assert.equal(invalidSig.status, 401);
});

test('Steam OpenID explicit linking attaches Steam to a signed-in account and prevents stealing', async () => {
  const app = createApp({
    stores: d1Stores(sqliteD1()),
    allowedOrigins: [ORIGIN],
    auth: {
      secret: TEST_SECRET,
      baseURL: BASE_URL,
      emailPassword: true,
      steam: { webApiKey: 'test-key', fetch: mockSteamFetch() },
    },
  });

  // Create user 1 with email
  const signUp1 = await app.request(`${BASE_URL}/v1/auth/sign-up/email`, {
    method: 'POST',
    headers: { cookie: await registrationCookie(app), 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ name: 'Pilot One', email: 'one@example.com', password: 'password-one-1234' }),
  });
  const user1Cookie = cookieHeader(signUp1);

  // Link Steam to user 1
  const linkStart = await app.request(`${BASE_URL}/v1/auth/steam/start?link=1&callbackURL=/linked`, {
    headers: { cookie: user1Cookie },
  });
  assert.equal(linkStart.status, 302);
  const linkReturnTo = new URL(linkStart.headers.get('location')!).searchParams.get('openid.return_to')!;
  const linkCb = await app.request(openIdCallbackUrl(linkReturnTo), {
    headers: { cookie: `${user1Cookie}; ${cookieHeader(linkStart)}` },
  });
  assert.equal(linkCb.status, 302);
  assert.equal(linkCb.headers.get('location'), '/linked');

  const accountsRes = await app.request(`${BASE_URL}/v1/auth/list-accounts`, {
    headers: { cookie: user1Cookie },
  });
  const accounts = await accountsRes.json() as Array<{ id: string; providerId: string; accountId: string }>;
  assert.ok(accounts.some((a) => a.providerId === 'steam' && a.accountId === STEAM_ID));

  // User 2 cannot link the same SteamID
  const signUp2 = await app.request(`${BASE_URL}/v1/auth/sign-up/email`, {
    method: 'POST',
    headers: { cookie: await registrationCookie(app), 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ name: 'Pilot Two', email: 'two@example.com', password: 'password-two-1234' }),
  });
  const user2Cookie = cookieHeader(signUp2);
  const stealStart = await app.request(`${BASE_URL}/v1/auth/steam/start?link=1`, { headers: { cookie: user2Cookie } });
  const stealReturnTo = new URL(stealStart.headers.get('location')!).searchParams.get('openid.return_to')!;
  const stealCb = await app.request(openIdCallbackUrl(stealReturnTo), {
    headers: { cookie: `${user2Cookie}; ${cookieHeader(stealStart)}` },
  });
  assert.equal(stealCb.status, 409);

  // An account switch between the redirect and callback invalidates the link request.
  const switched = await app.request(BASE_URL + '/v1/auth/steam/start?link=1', {
    headers: { cookie: user2Cookie },
  });
  const returnTo = new URL(switched.headers.get('location')!).searchParams.get('openid.return_to')!;
  const result = await app.request(openIdCallbackUrl(returnTo), {
    headers: { cookie: user1Cookie + '; ' + cookieHeader(switched) },
  });
  assert.equal(result.status, 401);

  // Better Auth expects the internal row ID, not the external SteamID.
  const unlink = (accountId: string) => app.request(BASE_URL + '/v1/auth/unlink-account', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: user1Cookie },
    body: JSON.stringify({ accountId }),
  });
  assert.equal((await unlink(accounts.find(a => a.providerId === 'steam')!.id)).status, 200);
  const last = await unlink(accounts.find(a => a.providerId === 'credential')!.id);
  assert.equal(last.status, 400);
  assert.equal((await last.json() as { code: string }).code, 'FAILED_TO_UNLINK_LAST_ACCOUNT');
});

test('Steamworks desktop ticket signs in, sets session cookie, and rejects invalid/banned tickets', async () => {
  const unconfigured = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: { secret: TEST_SECRET, baseURL: BASE_URL, steam: {} },
  });
  const noConfigRes = await unconfigured.request(`${BASE_URL}/v1/auth/steam/ticket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ ticket: 'deadbeef0123456789abcdef', identity: STEAM_TICKET_IDENTITY }),
  });
  assert.equal(noConfigRes.status, 503);

  const app = createApp({
    stores: d1Stores(sqliteD1()),
    allowedOrigins: [ORIGIN],
    auth: {
      secret: TEST_SECRET,
      baseURL: BASE_URL,
      steam: { webApiKey: 'test-key', appId: '480', fetch: mockSteamFetch() },
    },
  });

  const badFormat = await app.request(`${BASE_URL}/v1/auth/steam/ticket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ ticket: 'not-hex!!' }),
  });
  assert.equal(badFormat.status, 400);
  // A ticket must say it was made for this service: no identity, or another, is refused before Steam is asked.
  for (const identity of [undefined, 'another-service', '']) {
    const res = await app.request(`${BASE_URL}/v1/auth/steam/ticket`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ ticket: 'deadbeef0123456789abcdef', identity }),
    });
    assert.equal(res.status, 400, String(identity));
  }

  const silent = () => app.request(BASE_URL + '/v1/auth/steam/ticket', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ ticket: 'deadbeef0123456789abcdef', identity: 'f-light' }),
  });
  assert.equal((await silent()).status, 403);

  const ok = await app.request(`${BASE_URL}/v1/auth/steam/ticket`, {
    method: 'POST',
    headers: { cookie: await registrationCookie(app), 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ ticket: 'deadbeef0123456789abcdef', identity: 'f-light' }),
  });
  assert.equal(ok.status, 200);
  assert.equal((await silent()).status, 200);
  const cookie = cookieHeader(ok);
  assert.ok(cookie.length > 0);
  const body = await ok.json() as { user: { name: string } };
  assert.equal(body.user.name, 'MaverickRC');

  const session = await (await app.request(`${BASE_URL}/v1/auth/get-session`, { headers: { cookie } })).json() as {
    user: { name: string };
  };
  assert.equal(session.user.name, 'MaverickRC');

  const bannedApp = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: {
      secret: TEST_SECRET,
      baseURL: BASE_URL,
      steam: { webApiKey: 'test-key', appId: '480', fetch: mockSteamFetch({ vacbanned: true }) },
    },
  });
  const banned = await bannedApp.request(`${BASE_URL}/v1/auth/steam/ticket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ ticket: 'deadbeef0123456789abcdef', identity: STEAM_TICKET_IDENTITY }),
  });
  assert.equal(banned.status, 401);
});

test('Steam OpenID blocks backslash callbackURL, binds return_to to state, and returns 503 on upstream failure', async () => {
  const app = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: {
      secret: TEST_SECRET,
      baseURL: BASE_URL,
      steam: { fetch: mockSteamFetch() },
    },
  });

  const backslashRedirect = await app.request(`${BASE_URL}/v1/auth/steam/start?callbackURL=${encodeURIComponent('/\\evil.example')}`);
  assert.equal(backslashRedirect.status, 400);

  // Browsers drop tabs and newlines in a URL: "/\t/evil.example" would land on //evil.example.
  for (const hidden of ['/\t/evil.example', '/\n/evil.example', '/\r/evil.example', '/\u0000/evil.example']) {
    const res = await app.request(`${BASE_URL}/v1/auth/steam/start?callbackURL=${encodeURIComponent(hidden)}`);
    assert.equal(res.status, 400, JSON.stringify(hidden));
  }
  const plainPath = await app.request(`${BASE_URL}/v1/auth/steam/start?callbackURL=${encodeURIComponent('/account?tab=1')}`);
  assert.equal(plainPath.status, 302);

  for (const tamperedReturnTo of [
    `${BASE_URL}/v1/auth/steam/callback-evil`,
    `${BASE_URL}/v1/auth/steam/callback?state=other`,
  ]) {
    const start = await app.request(`${BASE_URL}/v1/auth/steam/start`);
    const returnTo = new URL(start.headers.get('location')!).searchParams.get('openid.return_to')!;
    const cbUrl = new URL(openIdCallbackUrl(returnTo));
    cbUrl.searchParams.set('openid.return_to', tamperedReturnTo);
    const cb = await app.request(cbUrl.toString(), { headers: { cookie: cookieHeader(start) } });
    assert.equal(cb.status, 400);
  }

  const failingApp = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: {
      secret: TEST_SECRET,
      baseURL: BASE_URL,
      steam: {
        webApiKey: 'test-key',
        appId: '480',
        fetch: async () => { throw new Error('network down'); },
      },
    },
  });

  const failStart = await failingApp.request(`${BASE_URL}/v1/auth/steam/start`);
  const failReturnTo = new URL(failStart.headers.get('location')!).searchParams.get('openid.return_to')!;
  const failCb = await failingApp.request(openIdCallbackUrl(failReturnTo), {
    headers: { cookie: cookieHeader(failStart) },
  });
  assert.equal(failCb.status, 503);

  const failTicket = await failingApp.request(`${BASE_URL}/v1/auth/steam/ticket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ ticket: 'deadbeef0123456789abcdef', identity: STEAM_TICKET_IDENTITY }),
  });
  assert.equal(failTicket.status, 503);

  const badJsonApp = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: {
      secret: TEST_SECRET,
      baseURL: BASE_URL,
      steam: {
        webApiKey: 'test-key',
        appId: '480',
        fetch: async () => new Response('<html>bad gateway</html>', { status: 200 }),
      },
    },
  });

  const badJsonTicket = await badJsonApp.request(`${BASE_URL}/v1/auth/steam/ticket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ ticket: 'deadbeef0123456789abcdef', identity: STEAM_TICKET_IDENTITY }),
  });
  assert.equal(badJsonTicket.status, 503);
});

test('Steam OpenID refuses answers whose signature leaves out claimed_id, or that repeat a field', async () => {
  const app = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    // Steam would say is_valid:true: it checks only the fields openid.signed lists.
    auth: { secret: TEST_SECRET, baseURL: BASE_URL, steam: { fetch: mockSteamFetch() } },
  });
  const VICTIM = '76561198000000001';
  const victimUrl = `https://steamcommunity.com/openid/id/${VICTIM}`;

  const attempts: Array<(u: URL) => void> = [
    // claimed_id swapped and dropped from the signed list.
    (u) => {
      u.searchParams.set('openid.claimed_id', victimUrl);
      u.searchParams.set('openid.identity', victimUrl);
      u.searchParams.set('openid.signed', 'signed,op_endpoint,return_to,response_nonce,assoc_handle');
    },
    // return_to not signed.
    (u) => u.searchParams.set('openid.signed', 'signed,op_endpoint,claimed_id,identity,response_nonce,assoc_handle'),
    // identity differs from claimed_id.
    (u) => u.searchParams.set('openid.identity', victimUrl),
    // claimed_id twice: the first would be read here, the last sent to Steam.
    (u) => {
      const real = u.searchParams.get('openid.claimed_id')!;
      u.searchParams.set('openid.claimed_id', victimUrl);
      u.searchParams.append('openid.claimed_id', real);
    },
  ];
  for (const [i, tamper] of attempts.entries()) {
    const start = await app.request(`${BASE_URL}/v1/auth/steam/start`);
    const returnTo = new URL(start.headers.get('location')!).searchParams.get('openid.return_to')!;
    const cbUrl = new URL(openIdCallbackUrl(returnTo));
    tamper(cbUrl);
    const cb = await app.request(cbUrl.toString(), { headers: { cookie: cookieHeader(start) + '; ' + await registrationCookie(app) } });
    assert.equal(cb.status, 400, `attempt ${i}`);
    assert.equal(cookieHeader(cb).includes('session_token'), false, `attempt ${i}`);
  }
});
