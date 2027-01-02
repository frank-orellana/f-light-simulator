// pnpm --filter @f-light/web exec node --test e2e/usageReports.test.ts (pnpm check runs it)
// Usage reports are asked about first in the EU and the UK: what goes, and what is kept, before and after the answer.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { ref } from 'vue';
import { defaultProfile } from '@f-light/core/profile';

const NUMBER = '3f2c1a9e-8b7d-4c6e-9f10-112233445566';
const OLD_ERROR = { type: 'error', at: Date.now() - 1000, level: 'warning', code: 'old', message: 'before', browser: 'Test' };
const HELD = JSON.stringify([{ appVersion: '1', runtime: 'web', events: [OLD_ERROR] }]);

const cacheDir = mkdtempSync(join(tmpdir(), 'f-light-usage-test-'));
const kept = new Map<string, string>();
/** What the server says: an answer, a status, or nothing at all; and what the page asked and sent. */
let answer: { ask?: unknown } | number | 'offline', asked = 0;
let sent: { installId: string; events: { code: string }[] }[] = [];
let page: EventTarget, vite: ViteDevServer;
/** The page is gone: its timers too, but not what it kept. */
let close = () => {};

before(async () => {
  vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false }, logLevel: 'warn', cacheDir,
    optimizeDeps: { noDiscovery: true, include: [] },
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api'), __APP_VERSION__: JSON.stringify('test') },
  });
  Object.assign(globalThis, {
    location: { search: '' },
    localStorage: {
      getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); },
    },
    fetch: async (url: string, init?: RequestInit) => {
      if (url === '/api/v1/usage/ask-first') {
        asked++;
        assert.equal(init?.credentials, 'omit');
        if (answer === 'offline') throw new TypeError('no network');
        return typeof answer === 'number' ? new Response('{}', { status: answer }) : Response.json(answer);
      }
      sent.push(JSON.parse(await (init!.body as Blob).text()));
      return new Response();
    },
  });
});
after(async () => { close(); await vite.close(); rmSync(cacheDir, { recursive: true, force: true }); });
beforeEach(() => { close(); kept.clear(); asked = 0; sent = []; });

const settle = () => new Promise((done) => { setTimeout(done, 20); });

/** Opens the game anew: what the last start kept is all it knows. */
async function start(profile: { telemetry?: boolean } = {}) {
  close();
  page = new EventTarget();
  Object.assign(globalThis, {
    document: Object.assign(new EventTarget(), { hidden: false }),
    addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
  });
  vite.moduleGraph.invalidateAll();
  const telemetry = await vite.ssrLoadModule('/src/platform/telemetry.ts') as typeof import('../src/platform/telemetry');
  const choice = await vite.ssrLoadModule('/src/platform/usageChoice.ts') as typeof import('../src/platform/usageChoice');
  const { under13 } = await vite.ssrLoadModule('/src/platform/under13.ts') as typeof import('../src/platform/under13');
  const { useUsageReports } = await vite.ssrLoadModule('/src/app/useUsageReports.ts') as typeof import('../src/app/useUsageReports');
  close = () => telemetry.setTelemetryEnabled(false, true);
  const player = ref({ ...defaultProfile(), ...profile });
  const reports = useUsageReports(player);
  const fail = (code: string) => telemetry.track({ type: 'error', level: 'warning', code, message: 'x', browser: 'Test' });
  const seen = () => telemetry.track({ type: 'controller_seen', key: '1209:4f54', id: 'Pocket', vendorId: '1209', productId: '4f54', detectedType: 'radio' });
  /** What happens before the profile is loaded, and before the server answers. */
  fail('early');
  seen();
  reports.startUsageReports();
  fail('waiting');
  const beforeAnswer = { sent: sent.length, kept: [...kept.keys()] };
  await settle();
  return {
    ...reports, under13, beforeAnswer, fail, pause: choice.pauseUsageReports, number: telemetry.telemetryInstallId,
    /** As App.vue's changeTelemetry: the strip's buttons and the switch in Settings. */
    choose(on: boolean) { choice.chooseUsage(on ? 'yes' : 'no'); player.value.telemetry = on; },
    /** The page goes, which sends what waits. */
    async leave() { page.dispatchEvent(new Event('pagehide')); await settle(); return sent.flatMap((b) => b.events.map((e) => e.code)).filter(Boolean); },
  };
}
type Game = Awaited<ReturnType<typeof start>>;

const nothingGoes = async (game: Game) => {
  game.fail('later');
  assert.deepEqual(await game.leave(), []);
  assert.equal(sent.length, 0);
  assert.equal(game.number(), null, 'a bug report carries no number either');
};

test('EU or UK, never asked: the strip shows, and nothing is sent or kept before the answer', async () => {
  answer = { ask: true };
  const game = await start();
  assert.deepEqual(game.beforeAnswer, { sent: 0, kept: [] });
  assert.equal(game.usageAsked.value, true);
  assert.equal(game.usageOn.value, false);
  await nothingGoes(game);
  assert.equal(kept.size, 0, 'no device number');
  assert.equal((await start()).usageAsked.value, true, 'not answered: asked again');
});

test('Share: reports go from then on, with a new number, and the strip never comes back', async () => {
  answer = { ask: true };
  const game = await start();
  game.choose(true);
  assert.equal(game.usageAsked.value, false);
  assert.equal(game.usageOn.value, true);
  game.fail('after');
  assert.deepEqual(await game.leave(), ['after'], 'nothing of before the answer');
  assert.match(sent[0].installId, /^[0-9a-f-]{36}$/);
  const again = await start();
  assert.equal(again.usageAsked.value, false);
  assert.equal(again.usageOn.value, true);
  assert.equal(asked, 1, 'the server is not asked again');
});

test('No thanks: nothing goes, and the strip never comes back; Settings can turn reports on later', async () => {
  answer = { ask: true };
  const game = await start();
  game.choose(false);
  assert.equal(game.usageAsked.value, false);
  await nothingGoes(game);
  const again = await start({ telemetry: false });
  assert.equal(again.usageAsked.value, false);
  await nothingGoes(again);
  assert.equal(asked, 1);
  again.choose(true);
  again.fail('on');
  assert.deepEqual(await again.leave(), ['on']);
});

test('EU or UK, played before but never asked: asked too, and the old number and reports are gone', async () => {
  answer = { ask: true };
  kept.set('f-light.install', JSON.stringify(NUMBER));
  kept.set('f-light.telemetry-outbox', HELD);
  kept.set('f-light.telemetry-flights', '{}');
  kept.set('f-light.seen', '{"a":1}');
  const game = await start();
  assert.equal(game.usageAsked.value, true);
  assert.equal(kept.size, 0);
  await nothingGoes(game);
  game.choose(true);
  game.fail('after');
  assert.deepEqual(await game.leave(), ['after']);
  assert.notEqual(sent[0].installId, NUMBER);
});

test('reports turned off before, or under 13: they stay off, nobody is asked', async () => {
  answer = { ask: true };
  const off = await start({ telemetry: false });
  assert.equal(off.usageAsked.value, false);
  await nothingGoes(off);
  kept.set('f-light.under-13', '1');
  const child = await start();
  assert.equal(child.usageAsked.value, false);
  await nothingGoes(child);
  assert.equal(asked, 0);
});

test('"I\'m under 13" while the strip shows takes it away', async () => {
  answer = { ask: true };
  const game = await start();
  game.under13.value = true;
  assert.equal(game.usageAsked.value, false);
  await nothingGoes(game);
});

test('elsewhere: as before, what waited for the answer goes, and what an earlier start could not send', async () => {
  answer = { ask: false };
  kept.set('f-light.install', JSON.stringify(NUMBER));
  kept.set('f-light.telemetry-outbox', HELD);
  const game = await start();
  assert.equal(game.beforeAnswer.sent, 0);
  assert.equal(game.usageAsked.value, false);
  assert.equal(game.usageOn.value, true);
  assert.deepEqual((await game.leave()).sort(), ['early', 'old', 'waiting']);
  assert.ok(sent.every((b) => b.installId === NUMBER));
  assert.ok(kept.has('f-light.seen'), 'the controller counts once a day');
});

for (const [name, gives] of [['an unknown country', { ask: null }], ['no network', 'offline'], ['a server without the question', 404], ['a server that fails', 500], ['a strange answer', { ask: 'no' }]] as const) {
  test(`${name}: reports stay off without a strip, and the next start asks again`, async () => {
    answer = gives;
    kept.set('f-light.telemetry-outbox', HELD);
    const game = await start();
    assert.equal(game.usageAsked.value, false);
    assert.equal(game.usageOn.value, false);
    await nothingGoes(game);
    assert.equal(kept.has('f-light.install'), false);
    assert.equal(kept.get('f-light.telemetry-outbox'), HELD, 'held for a start that knows');
    answer = { ask: false };
    const next = await start();
    assert.equal(asked, 2);
    assert.ok((await next.leave()).includes('old'));
  });
}

test('a track being tried sends nothing, even when the answer comes later', async () => {
  answer = { ask: false };
  const game = await start();
  game.pause();
  await nothingGoes(game);
  assert.equal(game.usageAsked.value, false);
});
