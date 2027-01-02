// pnpm --filter @f-light/web exec node --test e2e/padNote.test.ts (pnpm check runs it)
// The note about a new controller goes by itself: when, when its time stands still, and that it then does as Later does.
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { effectScope, nextTick, ref } from 'vue';
import { defaultProfile } from '@f-light/core/profile';

const cacheDir = mkdtempSync(join(tmpdir(), 'f-light-pad-note-test-'));
let vite: ViteDevServer, close = () => {};
/** What the browser lists. */
let plugged: object[] = [];

const KNOWN = { id: 'xinput', mapping: 'standard', axes: [0, 0, 0, 0], buttons: 17 };
const STRANGE = { id: 'Strange Stick (Vendor: dead Product: 0001)', mapping: '', axes: [0, 0, 0], buttons: 2 };
const OTHER = { id: 'Another Stick (Vendor: dead Product: 0002)', mapping: '', axes: [0, 0, 0], buttons: 2 };
type Pad = typeof KNOWN;

before(async () => {
  vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false }, logLevel: 'error', cacheDir,
    optimizeDeps: { noDiscovery: true, include: [] }, define: { __APP_VERSION__: JSON.stringify('test') },
  });
  const page = new EventTarget();
  Object.assign(globalThis, {
    location: { search: '' }, document: Object.assign(new EventTarget(), { hidden: false, documentElement: {} }),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0', maxTouchPoints: 0, language: 'en', languages: ['en'], getGamepads: () => plugged },
  });
});
after(async () => { await vite.close(); rmSync(cacheDir, { recursive: true, force: true }); });
beforeEach((t) => {
  plugged = [];
  mock.timers.enable({ apis: ['setInterval', 'Date'] });
  (t as { after(run: () => void): void }).after(() => { close(); mock.timers.reset(); });
});

async function game() {
  const { useControllers } = await vite.ssrLoadModule('/src/app/useControllers.ts') as typeof import('../src/app/useControllers');
  const profile = ref(defaultProfile()), seen = ref(true), saves = { count: 0 }, scope = effectScope();
  const was = JSON.stringify(profile.value);
  const controllers = scope.run(() => useControllers({
    profile, loaded: ref(true), welcomeUp: ref(false), flying: ref(false), editingLayout: ref(false), inVr: () => false,
    powerNow: () => ({ airplane: null, running: false }) as never, save: () => { saves.count++; }, noteSeen: () => seen.value,
  }))!;
  close = () => scope.stop();
  return {
    ...controllers, seen,
    async plug(...pads: Pad[]) {
      plugged = pads.map((p, index) => ({ ...p, index, connected: true, buttons: Array.from({ length: p.buttons }, () => ({ pressed: false, value: 0 })) }));
      controllers.padSource.read(0.01);
      await nextTick();
    },
    /** Seconds go by, in the small steps of the page's timer. */
    async pass(seconds: number) { for (let ms = 0; ms < seconds * 1000; ms += 100) mock.timers.tick(100); await nextTick(); },
    savedNothing() { assert.equal(saves.count, 0); assert.equal(JSON.stringify(profile.value), was); assert.equal(controllers.calibrating.value, false); },
  };
}

test('a controller that flies at once: 4 s, and then nothing is saved and it still flies', async () => {
  const g = await game();
  await g.plug(KNOWN);
  assert.equal(g.padKnown.value?.flies, true);
  await g.pass(3.8);
  assert.equal(g.suggestCalibration.value, true);
  await g.pass(0.4);
  assert.equal(g.suggestCalibration.value, false);
  g.savedNothing();
  assert.ok(g.mapping.value);
  await g.plug();
  await g.plug(KNOWN);
  assert.equal(g.suggestCalibration.value, false, 'not again on this visit');
});

test('one that needs the player: 12 s', async () => {
  const g = await game();
  await g.plug(STRANGE);
  await g.pass(11.8);
  assert.equal(g.suggestCalibration.value, true);
  await g.pass(0.4);
  assert.equal(g.suggestCalibration.value, false);
  g.savedNothing();
});

test('the time stands still while the note is not seen or the player is on it, and goes on after', async () => {
  const g = await game();
  await g.plug(KNOWN);
  await g.pass(3);
  g.seen.value = false;
  await g.pass(60);
  assert.ok(Math.abs(g.noteTime.left.value - 1) < 0.01);
  g.seen.value = true;
  await g.pass(0.8);
  assert.equal(g.suggestCalibration.value, true);
  await g.pass(0.4);
  assert.equal(g.suggestCalibration.value, false);
});

test('another controller starts a full time of its own', async () => {
  const g = await game();
  await g.plug(STRANGE);
  await g.pass(10);
  await g.plug(STRANGE, OTHER);
  assert.equal(g.noteTime.left.value, 12);
  await g.pass(11.8);
  assert.equal(g.suggestCalibration.value, true);
  await g.pass(0.4);
  await g.plug(STRANGE);
  assert.equal(g.suggestCalibration.value, true, 'the first was not put off');
  assert.equal(g.noteTime.left.value, 12);
});
