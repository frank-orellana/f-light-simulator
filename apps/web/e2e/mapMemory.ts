// Whether memory grows as a player goes from map to map in one tab: on a USB phone or tablet, in Chrome, through the
// game's own menu. After each start it prints the memory of the page and of Chrome's GPU process as Android counts them,
// the page's JavaScript memory after a collection, and what the scene and WebGL hold.
//   pnpm bench --serve                                     in another window: the build to measure, and its address
//   pnpm smoke maps SERIAL http://127.0.0.1:PORT           four maps in turns, 12 starts
// Options: --maps ksfo,kbos,national-mall,grand-canyon, --starts 12, --fly 0 (seconds at full throttle on each, which
// streams more), --preset low, --aircraft tourer, --out FILE (the numbers, as JSON), --shots FOLDER (a picture of each start).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { defaultProfile } from '@f-light/core/profile';
import { withPreset, type GraphicsPreset } from '@f-light/core/settings';
import type { Page } from 'playwright';
import { help } from '../../../scripts/help.ts';
import { adbOf, browserTab, withDevice } from './usb.ts';

help(import.meta.url);
const { positionals: [serial, address], values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'), allowPositionals: true,
  options: {
    maps: { type: 'string', default: 'ksfo,kbos,national-mall,grand-canyon' }, starts: { type: 'string', default: '12' }, fly: { type: 'string', default: '0' },
    preset: { type: 'string', default: 'low' }, aircraft: { type: 'string', default: 'tourer' }, out: { type: 'string' }, shots: { type: 'string' },
  },
});
if (!serial || !address) throw new Error('Which device and which build? pnpm smoke maps SERIAL http://127.0.0.1:PORT');
const LOAD_MS = 300_000;
/** After the loading screen: trees, photos and far tiles still come in. */
const SETTLE_MS = 20_000;
const MB = 2 ** 20;

interface Held { contexts: number; textures: number; textureMB: number; buffers: number; bufferMB: number; programs: number }
interface SceneCounts { meshes: number; geometries: number; materials: number; textures: number }
interface Row extends Held { start: number; map: string; seconds: number; page: number; gpu: number; graphics: number; heap: number; arrays: number; scene?: SceneCounts }

/** In the page, before its scripts: what its WebGL contexts hold, in number and in bytes sent to them. */
function countWebgl() {
  const live = new Map<object, { textures: Map<object, number>; buffers: Map<object, number>; programs: Set<object>; bound: Map<number, object | null>; unit: number; units: Map<string, object | null> }>();
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...asked: unknown[]) {
    const gl = (getContext as (...all: unknown[]) => unknown).apply(this, asked) as WebGL2RenderingContext | null;
    if (!gl || asked[0] !== 'webgl2' || live.has(gl)) return gl;
    const held = { textures: new Map<object, number>(), buffers: new Map<object, number>(), programs: new Set<object>(), bound: new Map<number, object | null>(), unit: 0, units: new Map<string, object | null>() };
    live.set(gl, held);
    this.addEventListener('webglcontextlost', () => { live.delete(gl); });
    const after = (name: string, then: (given: any[], made: any) => void) => {
      const own = (gl as any)[name].bind(gl);
      (gl as any)[name] = (...given: any[]) => { const made = own(...given); then(given, made); return made; };
    };
    const faces = (target: number) => (target >= 0x8515 && target <= 0x851a ? 0x8513 : target);
    const texture = (target: number) => held.units.get(`${held.unit} ${faces(target)}`);
    const grow = (target: number, bytes: number) => { const it = texture(target); if (it) held.textures.set(it, (held.textures.get(it) ?? 0) + bytes); };
    /** Bytes of a texel, near enough: half floats and floats told apart, packed formats below. */
    const texel = (format: number) => ({ 0x8229: 1, 0x822b: 2, 0x8d62: 2, 0x8056: 2, 0x8057: 2, 0x1903: 1, 0x1907: 3, 0x8051: 3, 0x881a: 8, 0x8814: 16, 0x81a5: 2 } as Record<number, number>)[format] ?? 4;
    /** Packed: bytes of a block of 4 by 4. ETC2 and DXT1 without alpha 8, the rest 16. */
    const block = (format: number) => ([0x9274, 0x9275, 0x9276, 0x9277, 0x83f0, 0x83f1].includes(format) ? 8 : 16);
    after('activeTexture', ([unit]) => { held.unit = unit; });
    after('bindTexture', ([target, it]) => { held.units.set(`${held.unit} ${target}`, it); });
    after('createTexture', (_, it) => { held.textures.set(it, 0); });
    after('deleteTexture', ([it]) => { held.textures.delete(it); });
    const packed = (format: number) => (format >= 0x9270 && format <= 0x9279) || (format >= 0x83f0 && format <= 0x83f3) || (format >= 0x93b0 && format <= 0x93dd) || (format >= 0x8e8c && format <= 0x8e8f);
    const storage = (levels: number, format: number, w: number, h: number) => {
      let bytes = 0;
      for (let i = 0; i < levels; i++) {
        const wide = Math.max(1, w >> i), high = Math.max(1, h >> i);
        bytes += packed(format) ? Math.ceil(wide / 4) * Math.ceil(high / 4) * block(format) : wide * high * texel(format);
      }
      return bytes;
    };
    after('texStorage2D', ([target, levels, format, w, h]) => { grow(target, storage(levels, format, w, h) * (target === 0x8513 ? 6 : 1)); });
    after('texStorage3D', ([target, levels, format, w, h, deep]) => { grow(target, storage(levels, format, w, h) * deep); });
    after('texImage2D', (given) => {
      const [target, level, format] = given, image = given.at(-1);
      const [w, h] = given.length >= 9 ? [given[3], given[4]] : [image?.width ?? 0, image?.height ?? 0];
      if (level === 0) { const it = texture(target); if (it && faces(target) === target) held.textures.set(it, 0); }
      grow(target, w * h * texel(format));
    });
    after('texImage3D', ([target, , format, w, h, deep]) => { grow(target, w * h * deep * texel(format)); });
    after('compressedTexImage2D', ([target, , , , , , data]) => { grow(target, typeof data === 'number' ? data : data?.byteLength ?? 0); });
    after('generateMipmap', ([target]) => { const it = texture(target); if (it) held.textures.set(it, (held.textures.get(it) ?? 0) * 4 / 3); });
    after('bindBuffer', ([target, it]) => { held.bound.set(target, it); });
    after('createBuffer', (_, it) => { held.buffers.set(it, 0); });
    after('deleteBuffer', ([it]) => { held.buffers.delete(it); });
    after('bufferData', ([target, data]) => { const it = held.bound.get(target); if (it) held.buffers.set(it, typeof data === 'number' ? data : data?.byteLength ?? 0); });
    after('createProgram', (_, it) => { held.programs.add(it); });
    after('deleteProgram', ([it]) => { held.programs.delete(it); });
    return gl;
  } as typeof getContext;
  const sum = (all: Iterable<number>) => [...all].reduce((a, b) => a + b, 0);
  Object.assign(globalThis, {
    __held: () => {
      const all = [...live.values()];
      return {
        contexts: all.length, textures: sum(all.map((one) => one.textures.size)), textureMB: sum(all.map((one) => sum(one.textures.values()))) / 2 ** 20,
        buffers: sum(all.map((one) => one.buffers.size)), bufferMB: sum(all.map((one) => sum(one.buffers.values()))) / 2 ** 20, programs: sum(all.map((one) => one.programs.size)),
      };
    },
  });
}

const adb = adbOf(serial), maps = args.maps.split(','), undo: (() => unknown)[] = [];
/** Chrome's own processes now: the page's (the largest sandboxed one) and the GPU's, MB as Android counts them, shared parts shared out. */
function processes() {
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
  await page.locator('button.fly').first().waitFor({ state: 'detached' });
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
async function measure() {
  const page = await browserTab({ url: address }, adb, undo);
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

await withDevice(serial, async () => {
  try {
    await measure();
  } finally {
    for (const step of undo.reverse()) try { await step(); } catch (err) { console.warn(String(err)); }
  }
}, 'memory from map to map');
