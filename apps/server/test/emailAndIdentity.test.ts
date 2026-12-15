import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import type { EmailMessage } from '../src/email.ts';
import { memoryStores } from '../src/stores/index.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const BASE_URL = 'https://api.fly.example';
const TEST_SECRET = 'test-auth-secret-with-at-least-32-characters-0123456789';

function cookieHeader(res: Response): string {
  const list = res.headers.getSetCookie?.() ?? [];
  return list.map((c) => c.split(';')[0]).filter((pair) => !pair.endsWith('=')).join('; ');
}

const storeCases = [
  ['memory', () => memoryStores()],
  ['D1', () => d1Stores(sqliteD1())],
] as const;

for (const [name, make] of storeCases) {
  test(`${name}: Email OTP sign-in (localized), non-email default name, optional password, and unique @handle`, async () => {
    const sent: EmailMessage[] = [];
    const app = createApp({
      stores: make(),
      allowedOrigins: [ORIGIN],
      auth: {
        secret: TEST_SECRET,
        baseURL: BASE_URL,
        sendEmail: async (msg) => { sent.push(msg); },
      },
    });

    // 1. Request sign-in OTP in Spanish
    const sendRes = await app.request(`${BASE_URL}/v1/auth/email-otp/send-verification-otp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: ORIGIN,
        'accept-language': 'es-MX,es;q=0.9,en;q=0.5',
      },
      body: JSON.stringify({ email: 'piloto@example.com', type: 'sign-in' }),
    });
    assert.equal(sendRes.status, 200);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].locale, 'es');
    assert.equal(sent[0].type, 'sign-in');
    assert.match(sent[0].otp, /^\d{6}$/);
    assert.ok(sent[0].text.includes(sent[0].otp));

    // 2. Sign in with the 6-digit OTP -> creates account with non-email display name
    const otpSignIn = await app.request(`${BASE_URL}/v1/auth/sign-in/email-otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ email: 'piloto@example.com', otp: sent[0].otp }),
    });
    assert.equal(otpSignIn.status, 200);
    const cookie = cookieHeader(otpSignIn);
    assert.ok(cookie.length > 0);

    const session1 = await (await app.request(`${BASE_URL}/v1/auth/get-session`, { headers: { cookie } })).json() as {
      user: { name: string; email: string; handle?: string | null };
    };
    assert.equal(session1.user.email, 'piloto@example.com');
    assert.equal(session1.user.name, 'Pilot');
    assert.equal(session1.user.handle ?? null, null);

    // 3. Optionally set a password on the OTP-created account
    const setPw = await app.request(`${BASE_URL}/v1/account/password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ newPassword: 'my-optional-password-123' }),
    });
    assert.equal(setPw.status, 200);

    // Calling set-password again rejects with 409 (must use change-password once set)
    const setPwAgain = await app.request(`${BASE_URL}/v1/account/password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ newPassword: 'another-password-456' }),
    });
    assert.equal(setPwAgain.status, 409);

    // Sign in with the newly set password works
    const pwSignIn = await app.request(`${BASE_URL}/v1/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ email: 'piloto@example.com', password: 'my-optional-password-123' }),
    });
    assert.equal(pwSignIn.status, 200);

    // 4. Unique @handle availability & identity update
    const reserved = await (await app.request(`${BASE_URL}/v1/account/handle-available?handle=admin`)).json() as {
      available: boolean; reason?: string;
    };
    assert.deepEqual(reserved, { available: false, reason: 'reserved' });

    const avail = await (await app.request(`${BASE_URL}/v1/account/handle-available?handle=@Sky_Ace`)).json() as {
      available: boolean; handle: string;
    };
    assert.deepEqual(avail, { available: true, handle: 'sky_ace' });

    for (const input of [{ displayName: 'Ѕupport' }, { handle: 'pilot_sh1t' }]) {
      const rejected = await app.request(BASE_URL + '/v1/account/identity', {
        method: 'PATCH', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify(input),
      });
      assert.equal(rejected.status, 400);
    }
    const bypass = await app.request(BASE_URL + '/v1/auth/update-user', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ name: 'Admin' }),
    });
    assert.equal(bypass.status, 404);

    const patch = await app.request(`${BASE_URL}/v1/account/identity`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ displayName: 'Sky Ace', handle: '@Sky_Ace' }),
    });
    assert.equal(patch.status, 200);
    assert.deepEqual(await patch.json(), { displayName: 'Sky Ace', handle: 'sky_ace' });

    // Owner still sees their own handle as available, anonymous sees it taken
    const anonCheck = await (await app.request(`${BASE_URL}/v1/account/handle-available?handle=sky_ace`)).json() as {
      available: boolean; reason?: string;
    };
    assert.equal(anonCheck.available, false);
    assert.equal(anonCheck.reason, 'taken');

    const ownCheck = await (await app.request(`${BASE_URL}/v1/account/handle-available?handle=sky_ace`, {
      headers: { cookie },
    })).json() as { available: boolean };
    assert.equal(ownCheck.available, true);

    // Session & export reflect updated display name and handle
    const session2 = await (await app.request(`${BASE_URL}/v1/auth/get-session`, { headers: { cookie } })).json() as {
      user: { name: string; handle: string | null };
    };
    assert.equal(session2.user.name, 'Sky Ace');
    assert.equal(session2.user.handle, 'sky_ace');

    // Second user cannot take the same handle
    const send2 = await app.request(`${BASE_URL}/v1/auth/email-otp/send-verification-otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ email: 'other@example.com', type: 'sign-in' }),
    });
    assert.equal(send2.status, 200);
    assert.equal(sent[1].locale, 'en');
    const signIn2 = await app.request(`${BASE_URL}/v1/auth/sign-in/email-otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ email: 'other@example.com', otp: sent[1].otp }),
    });
    const cookie2 = cookieHeader(signIn2);

    const conflict = await app.request(`${BASE_URL}/v1/account/identity`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: cookie2 },
      body: JSON.stringify({ handle: 'sky_ace' }),
    });
    assert.equal(conflict.status, 409);
    assert.deepEqual(await conflict.json(), { error: 'handle_taken' });

    // User 1 can clear their handle, allowing user 2 to claim it
    const clear = await app.request(`${BASE_URL}/v1/account/identity`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ handle: null }),
    });
    assert.equal(clear.status, 200);
    assert.deepEqual(await clear.json(), { displayName: 'Sky Ace', handle: null });

    const claim = await app.request(`${BASE_URL}/v1/account/identity`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie: cookie2 },
      body: JSON.stringify({ handle: 'sky_ace' }),
    });
    assert.equal(claim.status, 200);
  });
}

test('Email OTP returns 503 when no email sender is configured', async () => {
  const app = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: { secret: TEST_SECRET, baseURL: BASE_URL },
  });
  const res = await app.request(`${BASE_URL}/v1/auth/email-otp/send-verification-otp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email: 'pilot@example.com', type: 'sign-in' }),
  });
  assert.equal(res.status, 503);
});
