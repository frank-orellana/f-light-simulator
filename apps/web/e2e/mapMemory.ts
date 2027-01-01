// Whether memory grows as a player goes from map to map in one tab: on a USB phone or tablet, in Chrome, through the
// game's own menu. After each start it prints the memory of the page and of Chrome's GPU process as Android counts them,
// the page's JavaScript memory after a collection, and what the scene and WebGL hold.
//   pnpm bench --serve                                     in another window: the build to measure, and its address
//   pnpm smoke maps SERIAL http://127.0.0.1:PORT           four maps in turns, 12 starts
//   pnpm smoke maps pc http://127.0.0.1:PORT --preset medium   here, in headless Chromium: all but the processes' memory
// It has no limits and fails only when a map does not start: compare a map with itself a lap later.
// Options: --maps ksfo,kbos,national-mall,grand-canyon, --starts 12, --fly 0 (seconds at full throttle on each, which
// streams more), --preset low, --aircraft tourer, --out FILE (the numbers, as JSON), --shots FOLDER (a picture of each start).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { defaultProfile } from '@f-light/core/profile';
import { withPreset, type GraphicsPreset } from '@f-light/core/settings';
import type { Page } from 'playwright';
import { help } from '../../../scripts/help.ts';
import { launch } from './game.ts';
import { countWebgl, type Held } from './countWebgl.ts';
import { adbOf, browserTab, withDevice } from './usb.ts';

help(import.meta.url);
const { positionals: [serial, address], values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'), allowPositionals: true,
  options: {
    maps: { type: 'string', default: 'ksfo,kbos,national-mall,grand-canyon' }, starts: { type: 'string', default: '12' }, fly: { type: 'string', default: '0' },
    preset: { type: 'string', default: 'low' }, aircraft: { type: 'string', default: 'tourer' }, out: { type: 'string' }, shots: { type: 'string' },
  },
});
if (!serial || !address) throw new Error('Which device (or pc) and which build? pnpm smoke maps SERIAL http://127.0.0.1:PORT');
const LOAD_MS = 300_000;
/** After the loading screen: trees, photos and far tiles still come in. */
const SETTLE_MS = 20_000;
const MB = 2 ** 20;

interface SceneCounts { meshes: number; geometries: number; materials: number; textures: number }
interface Row extends Held { start: number; map: string; seconds: number; page: number; gpu: number; graphics: number; heap: number; arrays: number; scene?: SceneCounts }

const adb = serial === 'pc' ? undefined : adbOf(serial), maps = args.maps.split(','), undo: (() => unknown)[] = [];
/** Chrome's own processes now: the page's (the largest sandboxed one) and the GPU's, MB as Android counts them, shared parts shared out. */
function processes() {
  if (!adb) return { page: { total: 0 }, gpu: { total: 0, graphics: 0 } };
  const lines = adb('shell', 'ps', '-A', '-o', 'PID,RSS,NAME').split('\n').map((line) => line.trim().split(/\s+/)).filter(([, , name]) => name?.startsWith('com.android.chrome'));
  const largest = (what: RegExp) => lines.filter(([, , name]) => what.test(name)).sort((a, b) => Number(b[1]) - Number(a[1]))[0]?.[0];
  const of = (pid: string | undefined) => {
    const text = pid ? adb('shell', 'dumpsys', 'meminfo', pid) : '';
    const kb = (name: RegExp) => Number(name.exec(text)?.[1] ?? 0) / 1024;
    return { total: kb(/TOTAL(?: PSS)?:?\s+(\d+)/), graphics: kb(/Graphics:\s+(\d+)/), text };
  };
  return { page: of(largest(/sandboxed_process/)), gpu: of(largest(/privileged_process/)) };
}

async function start(page: Page, map: string, first: boolean) {
  if (!first) {
    await page.locator('.qb button').first().click();
    await page.locator('button').filter({ hasText: 'Change map', visible: true }).first().click();
    await page.locator(`.maps button:has(img[src*="${map}"])`).first().click();
  }
  const from = Date.now();
  await page.locator('button.fly').filter({ visible: true }).last().click(); // the one before it goes on with the last flight
  // A tap while the menu is still being put together can be lost: once more, then.
  const gone = { state: 'detached' } as const, buttons = page.locator('button.fly');
  await buttons.first().waitFor({ ...gone, timeout: 15_000 }).catch(() => buttons.filter({ visible: true }).last().click());
  await buttons.first().waitFor(gone);
  await page.locator('.race-loading').waitFor({ state: 'detached' });
  const seconds = (Date.now() - from) / 1000;
  if (Number(args.fly)) {
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(Number(args.fly) * 1000);
    await page.keyboard.up('KeyW');
  }
  await page.waitForTimeout(SETTLE_MS);
  return seconds;
}

const rows: Row[] = [];
async function pageHere() {
  const browser = await launch();
  undo.push(() => browser.close());
  return browser.newPage({ viewport: { width: 1280, height: 720 } });
}
async function measure() {
  const page = adb ? await browserTab({ url: address }, adb, undo) : await pageHere();
  page.setDefaultTimeout(LOAD_MS);
  let died = false;
  page.on('crash', () => { died = true; });
  await page.addInitScript(countWebgl);
  const profile = defaultProfile();
  await page.goto(new URL('favicon.svg', address).href);
  await page.evaluate((text) => { localStorage.setItem('f-light.profile', text); }, JSON.stringify({
    ...profile, updatedAt: 1, showWelcome: false, telemetry: false, soundVolume: 0,
    flight: { aircraft: args.aircraft, mode: 'freeflight', map: maps[0] }, graphics: { ...withPreset(profile.graphics, args.preset as GraphicsPreset, false, true), autoPreset: false },
  }));
  await page.goto(address);
  const devtools = await page.context().newCDPSession(page);
  if (args.shots) mkdirSync(args.shots, { recursive: true });
  console.log('start  map              load s   page MB  GPU MB  of it graphics  JS heap MB  arrays MB   WebGL: contexts  textures    MB   buffers    MB  programs   scene: meshes  geometries  materials  textures');
  for (let i = 0; i < Number(args.starts); i++) {
    const map = maps[i % maps.length];
    try {
      const seconds = await start(page, map, i === 0);
      if (args.shots) writeFileSync(join(args.shots, `${String(i + 1).padStart(2, '0')}-${map}.png`), Buffer.from((await devtools.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      const before = processes();
      await devtools.send('HeapProfiler.collectGarbage');
      const heap = await devtools.send('Runtime.getHeapUsage') as { usedSize: number; backingStorageSize?: number };
      const held = await page.evaluate(() => (globalThis as unknown as { __held: () => Held }).__held());
      const scene = await page.evaluate(() => {
        const it = (globalThis as unknown as { __scene?: () => { meshes: unknown[]; geometries: unknown[]; materials: unknown[]; textures: unknown[] } | undefined }).__scene?.();
        return it && { meshes: it.meshes.length, geometries: it.geometries.length, materials: it.materials.length, textures: it.textures.length };
      });
      const row: Row = {
        start: i + 1, map, seconds, page: before.page.total, gpu: before.gpu.total, graphics: before.gpu.graphics,
        heap: heap.usedSize / MB, arrays: (heap.backingStorageSize ?? 0) / MB, ...held, scene,
      };
      rows.push(row);
      const n = (value: number, wide: number, digits = 0) => value.toFixed(digits).padStart(wide);
      console.log(`${n(i + 1, 5)}  ${map.padEnd(15)} ${n(seconds, 7, 1)} ${n(row.page, 9)} ${n(row.gpu, 7)} ${n(row.graphics, 15)} ${n(row.heap, 11)} ${n(row.arrays, 10)} ${n(held.contexts, 18)} ${n(held.textures, 9)} ${n(held.textureMB, 5)} ${n(held.buffers, 9)} ${n(held.bufferMB, 5)} ${n(held.programs, 9)} ${n(scene?.meshes ?? 0, 16)} ${n(scene?.geometries ?? 0, 11)} ${n(scene?.materials ?? 0, 10)} ${n(scene?.textures ?? 0, 9)}`);
    } catch (err) {
      console.error(`Start ${i + 1}, ${map}: ${died ? 'the page died: Android or Chrome closed it' : err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      break;
    } finally {
      if (args.out) writeFileSync(args.out, JSON.stringify(rows, null, 1));
    }
  }
}

const run = async () => {
  try {
    await measure();
  } finally {
    for (const step of undo.reverse()) try { await step(); } catch (err) { console.warn(String(err)); }
  }
};
await (adb ? withDevice(serial, run, 'memory from map to map') : run());
