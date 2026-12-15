// pnpm --filter @f-light/web exec node --test e2e/profileSync.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { defaultProfile, cloudProfile, type Profile } from '@f-light/core/profile';

test('profile sync isolates owners, retries conflicts and ignores late responses', async () => {
  const vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false },
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api') },
  });
  try {
    const values = new Map<string, string>();
    Object.assign(globalThis, {
      location: { search: '' },
      localStorage: {
        getItem: (k: string) => values.get(k) ?? null,
        setItem: (k: string, v: string) => values.set(k, v),
        removeItem: (k: string) => values.delete(k),
      },
    });
    const { createSyncingProfileStore } = await vite.ssrLoadModule('/src/platform/syncProfileStore.ts');
    const store = createSyncingProfileStore();
    let latest: Profile = defaultProfile();
    store.onSynced((p: Profile) => { latest = p; });
    const local = defaultProfile();
    local.graphics.fov.onboard = 15;
    local.language = 'es';
    local.controllers = { radio: { type: 'radio' } };
    let puts = 0;
    globalThis.fetch = async (url, init) => {
      assert.match(String(url), /owner=alice/);
      if (init?.method !== 'PUT') return Response.json({ profile: null });
      const { profile } = JSON.parse(String(init.body));
      assert.ok(!('graphics' in profile || 'flight' in profile));
      if (++puts === 1) {
        const changed = cloudProfile({ ...defaultProfile(), telemetry: false }, 'tablet');
        return Response.json({ current: { profile: changed, updatedAt: 2 } }, { status: 409 });
      }
      assert.ok(profile.layoutsByForm.tablet && profile.layoutsByForm.desktop);
      return Response.json({ profile, updatedAt: 3 });
    };
    assert.ok(await store.setAccount('alice', local));
    assert.equal(puts, 2);
    assert.equal(latest.telemetry, false);
    assert.equal(latest.graphics.fov.onboard, 15);
    const pending = Promise.withResolvers<Response>();
    globalThis.fetch = () => pending.promise;
    const stale = store.syncNow(latest);
    await store.setAccount(null, latest);
    pending.resolve(Response.json({ profile: cloudProfile(local, 'desktop'), updatedAt: 99 }));
    assert.equal(await stale, null);
    assert.equal(values.has('f-light.profile.syncBase'), false);
    assert.equal(values.has('f-light.profile.syncMeta'), false);
    const guest = await store.load();
    assert.deepEqual(guest.controllers, {});
    assert.equal(guest.language, null);
    assert.equal(guest.telemetry, false);
    assert.equal(guest.graphics.fov.onboard, 15);
    globalThis.fetch = async (url, init) => {
      assert.match(String(url), /owner=bob/);
      if (!init?.body) return Response.json({ profile: null });
      const { profile } = JSON.parse(String(init.body));
      assert.deepEqual(profile.controllers, {});
      return Response.json({ profile, updatedAt: 4 });
    };
    assert.ok(await store.setAccount('bob', guest));
  } finally {
    await vite.close();
  }
});
