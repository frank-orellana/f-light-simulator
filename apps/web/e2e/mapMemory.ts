// Whether memory grows as a player goes from map to map in one tab: on a USB phone or tablet, in Chrome, through the
// game's own menu. After each start it prints the memory of the page and of Chrome's GPU process as Android counts them,
// the page's JavaScript memory after a collection, and what the scene and WebGL hold.
//   pnpm bench --serve                                     in another window: the build to measure, and its address
//   pnpm smoke maps SERIAL http://127.0.0.1:PORT           four maps in turns, 12 starts
//   pnpm smoke maps pc http://127.0.0.1:PORT --preset medium   here, in headless Chromium: all but the processes' memory
// It has no limits and fails only when a map does not start: compare a map with itself a lap later.
//   pnpm smoke maps pc http://127.0.0.1:PORT --repeat preset --maps kbos   on one map, a thing a player does again and
// again, a row for each round of it after the first start (--starts: rows): preset (Low, Medium, High in turns; --presets medium,ultra for
// others), season, aircraft (a helicopter, a drone and two airplanes), menu (a new flight from the menu, then the menu and
// back to it), reset (20 times), away (from edge to edge of the map, a minute, at 1500 m). Growth in the
// first round or two is caches filling. --snapshots FOLDER: the page's heap after the third round (the fourth row) and after the last.
// Options: --maps ksfo,kbos,national-mall,grand-canyon, --starts 12, --fly 0 (seconds at full throttle on each, which
// streams more), --preset low, --aircraft tourer, --out FILE (the numbers, as JSON), --shots FOLDER (a picture of each start).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { defaultProfile } from '@f-light/core/profile';
import { withPreset, type GraphicsPreset } from '@f-light/core/settings';
import type { FlightSession } from '@f-light/core/session';
import type { CDPSession, Page } from 'playwright';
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
    repeat: { type: 'string' }, presets: { type: 'string', default: 'low,medium,high' }, snapshots: { type: 'string' },
  },
});
if (!serial || !address) throw new Error('Which device (or pc) and which build? pnpm smoke maps SERIAL http://127.0.0.1:PORT');
const LOAD_MS = 300_000;
/** After the loading screen: trees, photos and far tiles still come in. */
const SETTLE_MS = 20_000;
/** After each change in a round (--repeat), and after the round. */
const STEP_MS = 6000;
const AWAY_MS = 60_000;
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

/** In the settings' graphics tab, over the menu of the flight under way, then back to that flight. */
async function setGraphics(page: Page, group: string, name: string) {
  await page.locator('.qb button').first().click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Graphics' }).click();
  await page.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true }).click();
  await page.locator('button.done').click();
  await page.locator('button.fly').filter({ hasText: 'Resume', visible: true }).click();
  await page.locator('.race-loading').waitFor({ state: 'detached' });
  await page.waitForTimeout(STEP_MS);
}
/** From the menu of the flight under way, into a new one. */
async function flyAnew(page: Page, pick?: () => Promise<unknown>) {
  await page.locator('.qb button').first().click();
  await pick?.();
  await page.locator('button.fly').filter({ visible: true }).last().click();
  await page.locator('button.fly').first().waitFor({ state: 'detached' });
  await page.locator('.race-loading').waitFor({ state: 'detached' });
  await page.waitForTimeout(STEP_MS);
}
const title = (word: string) => word[0].toUpperCase() + word.slice(1);
/** One round of each thing to repeat, which ends as it began. */
const ROUNDS: Record<string, (page: Page) => Promise<unknown>> = {
  preset: async (page) => { for (const one of args.presets.split(',')) await setGraphics(page, 'Graphics quality', title(one)); },
  season: async (page) => { for (const one of ['Summer', 'Autumn']) await setGraphics(page, 'Season', one); },
  aircraft: async (page) => {
    for (const type of ['Helicopter', 'Drone', 'Airplane']) await flyAnew(page, () => page.getByRole('button', { name: type, exact: true }).click());
    await flyAnew(page, () => page.locator('.peek.next').click());
  },
  menu: async (page) => {
    await flyAnew(page);
    await page.locator('.qb button').first().click();
    await page.waitForTimeout(1000);
    await page.locator('button.fly').filter({ hasText: 'Resume', visible: true }).click();
    await page.waitForTimeout(1000);
  },
  reset: async (page) => { for (let i = 0; i < 20; i++) { await page.locator('.qb button').nth(1).click(); await page.waitForTimeout(250); } },
  away: async (page) => {
    await page.evaluate(async (ms) => {
      const session = (globalThis as unknown as { __session: FlightSession }).__session, { x0, x1 } = session.status.area;
      const from = performance.now(), start = session.aircraft.state.position[0], ways = [x1 - 500, x0 + 500, start];
      const length = ways.reduce((sum, to, i) => sum + Math.abs(to - (ways[i - 1] ?? start)), 0);
      await new Promise<void>((done) => {
        const step = () => {
          let left = length * (performance.now() - from) / ms, x = start;
          for (const to of ways) {
            const way = to - x;
            x += Math.sign(way) * Math.min(Math.abs(way), left);
            left = Math.max(0, left - Math.abs(way));
          }
          const { position, velocity } = session.aircraft.state; // its own, not a copy
          position[0] = x;
          position[1] = 1500;
          velocity.fill(0);
          if (performance.now() - from > ms) done();
          else requestAnimationFrame(step);
        };
        step();
      });
    }, AWAY_MS);
  },
};

async function snapshot(devtools: CDPSession, file: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
  const write = ({ chunk }: { chunk: string }) => { appendFileSync(file, chunk); };
  devtools.on('HeapProfiler.addHeapSnapshotChunk', write);
  await devtools.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  devtools.off('HeapProfiler.addHeapSnapshotChunk', write);
}

const rows: Row[] = [];
async function pageHere() {
  const browser = await launch();
  undo.push(() => browser.close());
  return browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 720 } });
}
async function measure() {
  const again = args.repeat ? ROUNDS[args.repeat] : undefined;
  if (args.repeat && !again) throw new Error(`--repeat ${Object.keys(ROUNDS).join(', ')}`);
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
    const map = again ? maps[0] : maps[i % maps.length];
    try {
      const from = Date.now();
      let seconds: number;
      if (again && i) {
        await again(page);
        // Back to the start: a flight that begins in the air goes on meanwhile, and streams more ground each round.
        await page.locator('.qb button').nth(1).click();
        await page.waitForTimeout(STEP_MS);
        seconds = (Date.now() - from) / 1000;
      } else seconds = await start(page, map, i === 0);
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
      if (args.snapshots && (i === 3 || i === Number(args.starts) - 1)) await snapshot(devtools, join(args.snapshots, `${args.repeat ?? 'maps'}-${i + 1}.heapsnapshot`));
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
