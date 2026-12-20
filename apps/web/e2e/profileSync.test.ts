// pnpm --filter @f-light/web exec node --test e2e/profileSync.test.ts (pnpm check runs it)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { defaultProfile, cloudProfile, type Profile } from '@f-light/core/profile';

test('profile sync isolates owners, retries conflicts and ignores late responses', async () => {
  // Its own dependency cache, and no dependency scan: the dev server's cache in node_modules/.vite
  // (Babylon optimised as the game's config says) stays as it is.
  const cacheDir = mkdtempSync(join(tmpdir(), 'f-light-sync-test-'));
  const vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false }, logLevel: 'warn',
    cacheDir, optimizeDeps: { noDiscovery: true, include: [] },
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api') },
  });
  try {
    const values = new Map<string, string>();
    Object.assign(globalThis, {
      location: { search: '' },
      // A desktop's screen, for the layout this device saves (platform/device.ts formFactor).
      screen: { width: 1920, height: 1080 },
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

    // An offline edit should upload on reconnect, but its late acknowledgement
    // must never replace the next player's profile, even if fetch ignores abort.
    const edited = { ...latest, language: 'es', controllers: local.controllers };
    const uploading = Promise.withResolvers<void>();
    const ack = Promise.withResolvers<Response>();
    globalThis.fetch = async (url, init) => {
      if (!init?.body) return Response.json({ profile: null });
      const { profile } = JSON.parse(String(init.body));
      if (String(url).endsWith('owner=alice')) {
        assert.deepEqual(profile.controllers, {});
        return Response.json({ profile, updatedAt: 5 });
      }
      assert.equal(profile.language, 'es');
      assert.equal(profile.telemetry, false);
      uploading.resolve();
      return ack.promise;
    };
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await store.save(edited);
    assert.equal(await store.syncNow(), null);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const oldUpload = store.syncNow();
    await uploading.promise;
    assert.ok(await store.setAccount('alice', edited));
    ack.resolve(Response.json({ profile: cloudProfile(edited, 'desktop'), updatedAt: 90 }));
    assert.equal(await oldUpload, null);
    assert.deepEqual((await store.load()).controllers, {});
    assert.equal(latest.language, null);
    assert.equal(JSON.parse(values.get('f-light.profile.syncMeta')!).userId, 'alice');
  } finally {
    await vite.close();
    rmSync(cacheDir, { recursive: true, force: true });
  }
});
