import { test } from 'node:test';
import { registrationCookie } from './eligibility.ts';
import assert from 'node:assert/strict';
import { cloudProfile, defaultProfile, type Profile } from '@f-light/core/profile';
import { mergeProfile } from '@f-light/core/profileMerge';
import { recordTutorialCompletion } from '@f-light/core/progress';
import { createApp } from '../src/app.ts';
import { d1Stores } from '../src/d1/index.ts';
import { memoryStores } from '../src/stores/index.ts';
import { MAX_USER_INSTALLS } from '../src/stores/profiles.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ORIGIN = 'https://fly.example';
const BASE_URL = 'https://api.fly.example';
const TEST_SECRET = 'test-auth-secret-with-at-least-32-characters-0123456789';
const INSTALL_ID = '3F2C1A9E-8B7D-4C6E-9F10-112233445566';

function cookieHeader(res: Response): string {
  const list = res.headers.getSetCookie?.() ?? [];
  return list.map((c) => c.split(';')[0]).filter((pair) => !pair.endsWith('=')).join('; ');
}

async function signUp(app: ReturnType<typeof createApp>, email = 'pilot@example.com') {
  const res = await app.request(`${BASE_URL}/v1/auth/sign-up/email`, {
    method: 'POST',
    headers: { cookie: await registrationCookie(app), 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ name: 'Sky Pilot', email, password: 'correct-horse-battery-staple' }),
  });
  assert.equal(res.status, 200);
  const body = await res.json() as { user: { id: string } };
  return { cookie: cookieHeader(res), userId: body.user.id };
}

const storeCases = [
  ['memory', () => ({ stores: memoryStores(), db: undefined as ReturnType<typeof sqliteD1> | undefined })],
  ['D1', () => {
    const db = sqliteD1();
    return { stores: d1Stores(db), db };
  }],
] as const;

for (const [name, make] of storeCases) {
  test(`${name}: profile GET/PUT, conflict detection, install linking, export, and delete cleanup`, async () => {
    let clock = 1_700_000_000_000;
    const { stores, db } = make();
    const app = createApp({
      stores,
      allowedOrigins: [ORIGIN],
      now: () => clock,
      auth: { secret: TEST_SECRET, baseURL: BASE_URL, emailPassword: true },
    });

    // Unauthenticated requests are rejected
    assert.equal((await app.request(`${BASE_URL}/v1/profile`)).status, 401);
    assert.equal((await app.request(`${BASE_URL}/v1/profile`, { method: 'PUT', body: '{}' })).status, 401);
    assert.equal((await app.request(`${BASE_URL}/v1/account/install`, { method: 'POST', body: '{}' })).status, 401);
    assert.equal((await app.request(`${BASE_URL}/v1/account/export`)).status, 401);

    const { cookie, userId } = await signUp(app);

    for (const method of ['GET', 'PUT']) {
      const stale = await app.request(BASE_URL + '/v1/profile?owner=other', { method, headers: { cookie } });
      assert.equal(stale.status, 403);
    }
    // No profile yet
    const emptyRes = await app.request(`${BASE_URL}/v1/profile`, { headers: { cookie } });
    assert.equal(emptyRes.status, 200);
    assert.deepEqual(await emptyRes.json(), { profile: null });

    // Reject bad payloads
    assert.equal((await app.request(`${BASE_URL}/v1/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: '{bad',
    })).status, 400);
    assert.equal((await app.request(`${BASE_URL}/v1/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ profile: { version: 99 } }),
    })).status, 400);
    assert.equal((await app.request(`${BASE_URL}/v1/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ profile: defaultProfile(), expectedUpdatedAt: Number.MAX_SAFE_INTEGER }),
    })).status, 400);

    // First save with expectedUpdatedAt: 0 succeeds
    const profile1: Profile = { ...defaultProfile(), language: 'es', soundVolume: 0.4 };
    const lesson = 'rc-plane-controls';
    profile1.progress = recordTutorialCompletion(profile1.progress, lesson,
      { score: 92, elapsed: 60, now: clock }).progress;
    const save1 = await app.request(`${BASE_URL}/v1/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ profile: profile1, expectedUpdatedAt: 0 }),
    });
    assert.equal(save1.status, 200);
    const saved1 = await save1.json() as { version: number; updatedAt: number; profile: Profile };
    assert.equal(saved1.version, 2);
    assert.equal(saved1.updatedAt, clock);
    assert.equal(saved1.profile.language, 'es');
    assert.equal(saved1.profile.soundVolume, 0.4);
    assert.ok(!('graphics' in saved1.profile) && !('flight' in saved1.profile));

    // GET returns the saved profile
    const fetched = await (await app.request(`${BASE_URL}/v1/profile`, { headers: { cookie } })).json() as typeof saved1;
    assert.equal(fetched.updatedAt, saved1.updatedAt);
    assert.equal(fetched.profile.language, 'es');
    assert.deepEqual(fetched.profile.progress, profile1.progress);

    // Stale expectedUpdatedAt (another device saving against old state) returns 409 + current
    clock += 5000;
    const offline = defaultProfile();
    offline.language = 'en';
    offline.progress = recordTutorialCompletion(offline.progress, lesson,
      { score: 80, elapsed: 45, now: clock }).progress;
    const conflict = await app.request(`${BASE_URL}/v1/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ profile: offline, expectedUpdatedAt: 0 }),
    });
    assert.equal(conflict.status, 409);
    const conflictBody = await conflict.json() as { error: string; current: typeof saved1 };
    assert.equal(conflictBody.error, 'conflict');
    assert.equal(conflictBody.current.updatedAt, saved1.updatedAt);
    assert.equal(conflictBody.current.profile.language, 'es');

    // Retrying with current.updatedAt succeeds
    const save2 = await app.request(`${BASE_URL}/v1/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        profile: mergeProfile({ ...offline, updatedAt: clock }, conflictBody.current.profile),
        expectedUpdatedAt: conflictBody.current.updatedAt,
      }),
    });
    assert.equal(save2.status, 200);
    const saved2 = await save2.json() as typeof saved1;
    assert.equal(saved2.profile.language, 'en');
    assert.equal(saved2.updatedAt, clock);
    const restored = await (await app.request(`${BASE_URL}/v1/profile`, { headers: { cookie } })).json() as typeof saved1;
    assert.deepEqual(restored.profile.progress.tutorials[lesson], {
      completedAt: saved1.updatedAt, bestScore: 92, bestTime: 45,
    });
    assert.deepEqual(restored.profile.progress.achievements, profile1.progress.achievements);

    // Unknown fields are stripped, null controllers skipped, and far-future updatedAt clamped.
    const skewed = {
      ...defaultProfile(),
      language: 'en',
      updatedAt: clock + 365 * 86400_000,
      extraSecret: 'strip-me',
      controllers: { bad: null },
    };
    const saveSkewed = await app.request(`${BASE_URL}/v1/profile`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ profile: skewed, expectedUpdatedAt: saved2.updatedAt }),
    });
    assert.equal(saveSkewed.status, 200);
    const savedSkewed = await saveSkewed.json() as typeof saved1;
    assert.equal('extraSecret' in savedSkewed.profile, false);
    assert.deepEqual(savedSkewed.profile.controllers, {});
    assert.equal(savedSkewed.updatedAt, clock + 5 * 60 * 1000);
    clock = savedSkewed.updatedAt;

    if (db) {
      await assert.rejects(() => stores.profiles.save('nonexistent-user', cloudProfile(defaultProfile()), 0));
    }

    // Link telemetry install id (rejects non-UUID, normalizes case, idempotent)
    assert.equal((await app.request(`${BASE_URL}/v1/account/install`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ installId: 'not-a-uuid' }),
    })).status, 400);

    const link1 = await app.request(`${BASE_URL}/v1/account/install`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ installId: INSTALL_ID }),
    });
    assert.equal(link1.status, 204);
    clock += 1000;
    assert.equal((await app.request(`${BASE_URL}/v1/account/install`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ installId: INSTALL_ID.toLowerCase() }),
    })).status, 204);

    // Account data export includes user, linked accounts (no secrets), profile, and installs
    const exportRes = await app.request(`${BASE_URL}/v1/account/export`, { headers: { cookie } });
    assert.equal(exportRes.status, 200);
    const exported = await exportRes.json() as {
      exportedAt: string;
      user: { id: string; email: string; name: string };
      linkedAccounts: Array<{ providerId: string; password?: unknown }>;
      profile: Profile;
      installs: Array<{ installId: string; linkedAt: number }>;
    };
    assert.equal(exported.user.id, userId);
    assert.equal(exported.user.email, 'pilot@example.com');
    assert.equal(exported.linkedAccounts.length, 1);
    assert.equal(exported.linkedAccounts[0].providerId, 'credential');
    assert.equal(exported.linkedAccounts[0].password, undefined);
    assert.equal(exported.profile.language, 'en');
    assert.ok(!('graphics' in exported.profile || 'flight' in exported.profile));
    assert.deepEqual(Object.keys(exported.linkedAccounts[0]).sort(), ['accountId', 'createdAt', 'providerId']);
    assert.equal(exported.installs.length, 1);
    assert.deepEqual(exported.installs, [{ installId: INSTALL_ID.toLowerCase(), linkedAt: clock - 1000 }]);

    // Cap per-user linked installs, keeping the newest MAX_USER_INSTALLS entries.
    const extraTotal = MAX_USER_INSTALLS + 5;
    for (let i = 0; i < extraTotal; i++) {
      const suffix = i.toString(16).padStart(12, '0');
      await stores.profiles.linkInstall(userId, `00000000-0000-4000-8000-${suffix}`, clock + 10_000 + i);
    }
    const capped = await stores.profiles.listInstalls(userId);
    assert.equal(capped.length, MAX_USER_INSTALLS);
    assert.equal(capped[0].installId, `00000000-0000-4000-8000-${(5).toString(16).padStart(12, '0')}`);
    assert.equal(capped[capped.length - 1].installId, `00000000-0000-4000-8000-${(extraTotal - 1).toString(16).padStart(12, '0')}`);

    const change = (action: string, origin = ORIGIN, id = userId) => app.request(BASE_URL + '/v1/account/deletion', {
      method: 'POST', headers: { 'content-type': 'application/json', origin, cookie },
      body: JSON.stringify({ userId: id, action }),
    });
    const deadline = async () => {
      const res = await app.request(BASE_URL + '/v1/account/deletion', { headers: { cookie } });
      return (await res.json() as { deleteAt: number | null }).deleteAt;
    };
    assert.equal((await change('schedule', 'https://untrusted.example')).status, 403);
    assert.equal((await change('schedule', ORIGIN, 'another')).status, 409);
    const badDelJson = await app.request(BASE_URL + '/v1/account/deletion', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: '{bad',
    });
    assert.equal(badDelJson.status, 400);
    assert.deepEqual(await badDelJson.json(), { error: 'bad_json' });
    const bigDel = await app.request(BASE_URL + '/v1/account/deletion', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify({ userId, action: 'schedule', pad: 'x'.repeat(600) }),
    });
    assert.equal(bigDel.status, 413);
    assert.deepEqual(await bigDel.json(), { error: 'too_large' });
    for (const [method, path, body] of [
      ['POST', '/v1/account/install', { installId: INSTALL_ID }],
      ['PATCH', '/v1/account/identity', { displayName: 'New Name' }],
      ['POST', '/v1/account/password', { newPassword: 'another-valid-password' }],
    ] as const) {
      const evilOrigin = await app.request(BASE_URL + path, {
        method, headers: { 'content-type': 'application/json', origin: 'https://evil.example', cookie },
        body: JSON.stringify(body),
      });
      assert.equal(evilOrigin.status, 403, `${method} ${path} should block untrusted Origin`);
    }
    assert.equal(await deadline(), null);
    const week = 7 * 86400000;
    const savedClock = clock;
    clock = Date.now() + 2 * 86400000;
    assert.equal((await change('schedule')).status, 403);
    clock = savedClock;
    assert.equal((await change('schedule')).status, 200);
    const first = clock + week;
    clock++;
    assert.equal((await change('schedule')).status, 200);
    assert.equal(await deadline(), first);
    clock = first - 1;
    assert.equal((await change('cancel')).status, 200);
    await stores.auth.purgeDue(first);
    assert.ok(await stores.profiles.get(userId));
    assert.equal(await deadline(), null);
    assert.equal((await change('schedule')).status, 200);
    clock += week;
    const pending = await app.request(BASE_URL + '/v1/account/export', { headers: { cookie } });
    assert.equal(pending.headers.get('cache-control'), 'no-store');
    assert.equal((await pending.json() as { deleteAt: number }).deleteAt, clock);
    await stores.auth.purgeDue(clock - 1);
    assert.equal((await change('cancel')).status, 409);
    await stores.auth.purgeDue(clock);
    assert.equal((await app.request(BASE_URL + '/v1/account/export', { headers: { cookie } })).status, 401);
    assert.equal(await stores.profiles.get(userId), null);
    assert.deepEqual(await stores.profiles.listInstalls(userId), []);
    if (db) {
      assert.equal((db.raw.prepare('SELECT COUNT(*) AS n FROM user_profiles').get() as { n: number }).n, 0);
      assert.equal((db.raw.prepare('SELECT COUNT(*) AS n FROM user_installs').get() as { n: number }).n, 0);
    }
  });
}

test('a browser on another site cannot write the profile; export and deletion reads are rate limited', async () => {
  const app = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    auth: { secret: TEST_SECRET, baseURL: BASE_URL, emailPassword: true },
  });
  const { cookie } = await signUp(app);
  const profile = cloudProfile(defaultProfile());
  const put = (origin?: string) => app.request(`${BASE_URL}/v1/profile`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie, ...(origin ? { origin } : {}) },
    body: JSON.stringify({ profile }),
  });
  const refused = await put('https://evil.example');
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), { error: 'invalid_origin' });
  assert.equal((await put(ORIGIN)).status, 200);
  assert.equal((await put()).status, 200); // no Origin: not a browser on another site
  // The account's writes refuse it the same way, before they read the body or the session.
  for (const [method, path] of [['PATCH', '/v1/account/identity'], ['POST', '/v1/account/password'], ['POST', '/v1/account/install']]) {
    const res = await app.request(`${BASE_URL}${path}`, { method, headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
    assert.equal(res.status, 403, path);
    assert.deepEqual(await res.json(), { error: 'invalid_origin' }, path);
  }

  const limited = createApp({
    stores: memoryStores(),
    allowedOrigins: [ORIGIN],
    // Refuses only the account reads, so signing up still works.
    allowRequest: async (req) => !new URL(req.url).pathname.startsWith('/v1/account/'),
    auth: { secret: TEST_SECRET, baseURL: BASE_URL, emailPassword: true },
  });
  const signedIn = await signUp(limited);
  for (const path of ['/v1/account/export', '/v1/account/deletion']) {
    const res = await limited.request(`${BASE_URL}${path}`, { headers: { cookie: signedIn.cookie } });
    assert.equal(res.status, 429, path);
  }
});
