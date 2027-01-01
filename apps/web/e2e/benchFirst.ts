// pnpm bench --first: how smooth the game is where a player first looks at it: the start menu with its aircraft
// turning, then the first seconds of the flight. A new browser with nothing kept (cold: shaders and files
// too), then the same one again (warm). Firefox fills the main screen; Chromium, without a window, draws --size. Every frame's time is kept from opening the page on.
// --why: what ran in the longest ones, by a profile of the browser and by its WebGL calls (slower: not for comparing).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, firefox, type BrowserContext, type Page } from 'playwright';
import { defaultProfile } from '@f-light/core/profile';
import { withPreset, type GraphicsPreset } from '@f-light/core/settings';
import { drawWith, perf } from './game.ts';
import { chromiumSamples, explain, geckoSamples, type Sample } from './longFrames.ts';
import { line } from './table.ts';
import { adbOf, browserTab, withDevice } from './usb.ts';

/** How long the flight is watched, from the loading screen being gone. */
const FLIGHT_MS = 30_000;
const FRAME = 1000 / 60;

export interface FirstOptions {
  browser: string; preset: string; map: string; aircraft: string; /** Chromium's; Firefox fills the screen. */ size: { width: number; height: number }; why: boolean; /** Fly is pressed this long after the menu's aircraft is there, ms: so long the menu is watched. */ menuMs: number; /** Not warm after it. */ coldOnly: boolean; /** A phone on USB, in its Chrome. */ on?: string;
}
interface Part { longest: number; /** When the longest began, ms after it showed. */ at: number; over17: number; over25: number; over33: number; over50: number; lost: number }
/** turns: ms after it showed until the menu's aircraft turns, and turning: from then on. */
export interface FirstTimes { shown: number; menu: Part; turns: number; turning: Part; playable: number; flight: Part; /** ms of the flight until the world stands, the far city too: until all but 1 % of the meshes of its first 30 s are with the card. */ whole: number }
/** What the page keeps: each frame's time, when things showed, and what each frame's WebGL calls took. */
interface Kept { frames: number[]; /** Whether the menu's aircraft was drawn in the one before each. */ drew: boolean[]; marks: Record<string, number>; calls: { at: number; what: Record<string, [count: number, ms: number]> }[]; /** Of each frame: bytes of meshes given to the card, those of 4 KB or more at a time. */ given: number[] }

/** Runs in the page, before its own scripts. */
function record(why: boolean) {
  const kept: Kept = { frames: [], drew: [], marks: {}, calls: [], given: [] };
  const page = globalThis as unknown as { __first: Kept };
  page.__first = kept;
  let what: Record<string, [number, number]> = {}, some = false, drew = false;
  const wipe = WebGL2RenderingContext.prototype.clear;
  WebGL2RenderingContext.prototype.clear = function (mask) {
    drew ||= this.canvas instanceof HTMLCanvasElement && !!this.canvas.closest('.stage');
    wipe.call(this, mask);
  };
  let given = 0;
  const counted = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => void>;
  for (const [name, data] of [['bufferData', 1], ['bufferSubData', 2]] as const) {
    const own = counted[name];
    counted[name] = function (...args) {
      const bytes = (args[data] as ArrayBufferView | undefined)?.byteLength ?? 0;
      if (bytes >= 4096) given += bytes;
      own.apply(this, args);
    };
  }
  const mark = (name: string, now: number) => { kept.marks[name] ??= now; };
  const tick = (now: number) => {
    requestAnimationFrame(tick);
    kept.frames.push(now);
    kept.drew.push(drew);
    drew = false;
    kept.given.push(given);
    given = 0;
    if (some) kept.calls.push({ at: now, what });
    what = {};
    some = false;
    if (kept.marks.playable) return;
    const menu = document.querySelector('.start');
    if (menu) mark('menu', now);
    if (document.querySelector('.stage .drag')) mark('shown', now);
    if (kept.marks.shown && !menu) {
      mark('flying', now);
      if (now > kept.marks.flying && !document.querySelector('.race-loading')) mark('playable', now);
    }
  };
  requestAnimationFrame(tick);
  addEventListener('click', () => mark('fly', performance.now()), true); // the only one there is
  if (!why) return;
  let contexts = 0;
  const ASKED: Record<number, string> = { 0x8b82: 'LINK_STATUS', 0x8b81: 'COMPILE_STATUS', 0x91b1: 'COMPLETION_STATUS', 0x8b86: 'ACTIVE_UNIFORMS' };
  const names = new WeakMap<object, string>();
  const gl = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(gl)) {
    const own = Object.getOwnPropertyDescriptor(gl, name)?.value as unknown;
    if (typeof own !== 'function' || name === 'constructor') continue;
    gl[name] = function (this: object, ...args: unknown[]) {
      const from = performance.now(), out = own.apply(this, args) as unknown, ms = performance.now() - from;
      let context = names.get(this);
      if (!context) names.set(this, context = `#${++contexts}`);
      // What is asked for says whether it waits for the browser's other process to have made a shader.
      const asked = /^get(Program|Shader)Parameter$/.test(name) ? ` ${ASKED[args[1] as number] ?? args[1]}` : '';
      const kind = `${context} ${name}${asked}`, sum = what[kind] ??= [0, 0];
      sum[0]++;
      sum[1] += ms;
      some = true;
      return out;
    };
  }
}

/** The times between frames from `from` on, for `ms`. */
function between(frames: number[], from: number, ms: number) {
  const list: { at: number; ms: number }[] = [];
  for (let i = 1; i < frames.length; i++) if (frames[i] > from && frames[i - 1] < from + ms) list.push({ at: frames[i - 1], ms: frames[i] - frames[i - 1] });
  return list;
}
function part(frames: number[], from: number, ms: number): Part {
  const list = between(frames, from, ms).map((f) => f.ms), over = (limit: number) => list.filter((f) => f > limit).length;
  // A little over: a frame on time is measured up to a millisecond late.
  return { longest: Math.max(0, ...list), at: (between(frames, from, ms).find((f) => f.ms === Math.max(...list))?.at ?? from) - from, over17: over(FRAME + 2), over25: over(25), over33: over(2 * FRAME + 2), over50: over(3 * FRAME + 2), lost: list.reduce((sum, f) => sum + Math.max(0, f - FRAME - 1), 0) };
}

/** When the aircraft begins to turn for good: from then on it is drawn in every frame, for half a second at least. */
function turnsFrom({ frames, drew, marks }: Kept) {
  const RUN = 30;
  for (let i = frames.findIndex((at) => at >= marks.shown), run = 0; i < frames.length; i++) {
    run = drew[i] ? run + 1 : 0;
    if (run === RUN) return frames[i - RUN];
  }
  return Infinity;
}

function wholeFrom({ frames, given, marks }: Kept) {
  const from = frames.findIndex((at) => at >= marks.fly);
  let left = 0.01 * given.slice(from).reduce((sum, bytes) => sum + bytes, 0), i = given.length - 1;
  while (i > from && (left -= given[i]) >= 0) i--;
  return Math.max(0, frames[i] - marks.playable);
}

async function open(folder: string, { browser, size, why }: FirstOptions, gecko: string): Promise<BrowserContext> {
  if (browser === 'chromium') return chromium.launchPersistentContext(folder, { locale: 'en-US', viewport: size, args: drawWith(false) });
  if (browser !== 'firefox') throw new Error('--browser: firefox or chromium');
  // Headless, it would draw with the processor. Its own full screen and the screen's own scale: a set viewport is in CSS pixels, and
  // lay over two monitors where Windows makes all larger. 60 Hz on any monitor; timers as fine as the frames.
  return firefox.launchPersistentContext(folder, {
    locale: 'en-US', viewport: null, headless: false, args: ['-kiosk'],
    firefoxUserPrefs: { 'layout.frame_rate': 60, 'privacy.reduceTimerPrecision': false, 'webgl.force-enabled': true },
    env: {
      ...process.env as Record<string, string>,
      ...(why && {
        MOZ_PROFILER_STARTUP: '1', MOZ_PROFILER_SHUTDOWN: gecko, MOZ_PROFILER_STARTUP_ENTRIES: '67108864', MOZ_PROFILER_STARTUP_INTERVAL: '1',
        MOZ_PROFILER_STARTUP_FEATURES: 'js,cpu', MOZ_PROFILER_STARTUP_FILTERS: 'GeckoMain,Renderer,CanvasRenderer,Compositor,DOM Worker',
      }),
    },
  });
}

/** Where the window lies and what is drawn, in the screen's own pixels. */
interface Window { inner: [number, number]; at: [number, number]; screen: [number, number, left: number, top: number]; scale: number; drawn: [number, number] }
const windowOf = (page: Page) => page.evaluate((): Window => {
  const px = (v: number) => Math.round(v * devicePixelRatio), own = globalThis as unknown as { mozInnerScreenX?: number; mozInnerScreenY?: number };
  const view = screen as Screen & { left?: number; top?: number };
  const largest = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0] as HTMLCanvasElement | undefined;
  return {
    inner: [px(innerWidth), px(innerHeight)], at: [px(own.mozInnerScreenX ?? 0), px(own.mozInnerScreenY ?? 0)],
    screen: [px(view.width), px(view.height), px(view.left ?? 0), px(view.top ?? 0)], scale: devicePixelRatio, drawn: [largest?.width ?? 0, largest?.height ?? 0],
  };
});
/** On two monitors, or larger than one, its frames are not a player's. */
function checkFits({ inner, at, screen: [width, height, left, top] }: Window) {
  if (at[0] < left || at[1] < top || at[0] + inner[0] > left + width || at[1] + inner[1] > top + height) {
    throw new Error(`The window does not fit on one screen: ${inner.join('x')} at ${at.join(',')}, the screen ${width}x${height} at ${left},${top}.`);
  }
}

async function visit(page: Page, url: string, options: FirstOptions) {
  page.setDefaultTimeout(120_000);
  const start = defaultProfile();
  const profile = {
    ...start, updatedAt: 1, showWelcome: false, telemetry: false,
    flight: { ...start.flight, aircraft: options.aircraft, mode: 'freeflight', map: options.map },
    graphics: withPreset(start.graphics, options.preset as GraphicsPreset, false),
  };
  await page.addInitScript((saved) => localStorage.setItem('f-light.profile', saved), JSON.stringify(profile));
  await page.addInitScript(record, options.why);
  await page.goto(url, { waitUntil: 'commit' });
  if (options.browser === 'firefox') checkFits(await windowOf(page));
  await page.locator('.stage .drag').waitFor({ state: 'attached' }); // a phone has no room for it
  await page.waitForTimeout(options.menuMs);
  await page.getByRole('button', { name: 'Fly', exact: true }).click();
  await page.waitForFunction('globalThis.__first.marks.playable');
  await page.waitForTimeout(FLIGHT_MS + 500);
  if (await page.locator('.graphics-error').isVisible()) throw new Error('The 3D view could not be drawn.');
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    return gl ? String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)) : 'none';
  });
  const seenIn = await windowOf(page);
  const { origin, kept } = await page.evaluate(() => ({ origin: performance.timeOrigin, kept: (globalThis as unknown as { __first: Kept }).__first }));
  return { gpu, window: seenIn, origin, kept };
}

/** In a tab of its own. cold: with no file of the game kept; Chrome keeps its shaders, as nothing here can empty that. */
async function onPhone(serial: string, url: string, options: FirstOptions, cold: boolean) {
  const undo: (() => unknown)[] = [];
  try {
    const page = await browserTab({ url }, adbOf(serial), undo), devtools = await page.context().newCDPSession(page);
    if (cold) {
      await devtools.send('Network.clearBrowserCache');
      await devtools.send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'all' });
    }
    return await visit(page, url, options);
  } finally {
    for (const step of undo.reverse()) try { await step(); } catch (err) { console.warn(`${serial}: ${String(err)}`); }
  }
}

/** Opens the game cold and then warm in one new browser profile. */
export async function measureFirst(url: string, options: FirstOptions): Promise<Record<string, FirstTimes>> {
  const folder = mkdtempSync(join(tmpdir(), 'f-light-first-'));
  const out: Record<string, FirstTimes> = {};
  try {
    for (const state of options.coldOnly ? ['cold'] : ['cold', 'warm']) {
      const gecko = join(folder, `${state}.gecko.json`);
      let samples: Sample[] = [], seen: Awaited<ReturnType<typeof visit>>;
      if (options.on) seen = await withDevice(options.on, () => onPhone(options.on!, url, options, state === 'cold'), 'pnpm bench --first');
      else {
        const context = await open(join(folder, 'profile'), options, gecko);
        try {
          const page = context.pages()[0] ?? await context.newPage();
          const stop = options.why && options.browser === 'chromium' ? await chromiumSamples(page) : undefined;
          seen = await visit(page, url, options);
          if (stop) samples = await stop();
        } finally {
          await context.close();
        }
      }
      const { frames, marks, calls } = seen.kept, from = Math.max(marks.shown, turnsFrom(seen.kept));
      out[state] = {
        shown: marks.shown, menu: part(frames, marks.shown, options.menuMs), turns: from - marks.shown, turning: part(frames, from, marks.shown + options.menuMs - from),
        playable: marks.playable - marks.fly, flight: part(frames, marks.playable, FLIGHT_MS), whole: wholeFrom(seen.kept),
      };
      if (state === 'cold') {
        const { inner, at, screen, scale, drawn } = seen.window;
        console.log(`  ${options.browser}: ${seen.gpu}`);
        console.log(`  window ${inner.join('x')} at ${at.join(',')}${options.browser === 'firefox' ? ` on a screen of ${screen[0]}x${screen[1]}` : ''}, scale ${scale}; the flight drawn ${drawn.join('x')}`);
      }
      if (options.why && options.browser === 'firefox') samples = geckoSamples(JSON.parse(readFileSync(gecko, 'utf8')), url, seen.origin);
      const kept = join(perf, 'first', `${options.on?.replaceAll(':', '-') ?? options.browser}-${options.map}-${options.preset}-${state}`);
      mkdirSync(join(perf, 'first'), { recursive: true });
      writeFileSync(`${kept}.json`, JSON.stringify({ ...seen, samples }));
      if (!options.why) continue;
      for (const [name, from, ms] of [['menu', marks.shown, options.menuMs], ['flight', marks.playable, FLIGHT_MS]] as const) {
        console.log(`\n${state}, ${name}: the longest frames (ms after it showed)`);
        console.log(explain(between(frames, from, ms), from, samples, calls));
      }
      console.log(`  All of it: ${kept}.json`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  return out;
}

const COLUMNS = ['longest', 'at s', '>17 ms', '>25 ms', '>33 ms', '>50 ms', 'lost ms'];
const cells = (p: Part) => [String(Math.round(p.longest)), (p.at / 1000).toFixed(1), ...[p.over17, p.over25, p.over33, p.over50, p.lost].map((v) => String(Math.round(v)))];
export function showFirst(seen: Record<string, FirstTimes>) {
  console.log(line(['menu, until Fly', 'shown s', ...COLUMNS]));
  for (const [name, r] of Object.entries(seen)) console.log(line([name, (r.shown / 1000).toFixed(2), ...cells(r.menu)]));
  console.log(line(['aircraft turning', 'from s', ...COLUMNS]));
  for (const [name, r] of Object.entries(seen)) console.log(line([name, (r.turns / 1000).toFixed(2), ...cells(r.turning)]));
  console.log(line(['flight, first 30 s', 'after Fly', ...COLUMNS, 'whole s']));
  for (const [name, r] of Object.entries(seen)) console.log(line([name, (r.playable / 1000).toFixed(2), ...cells(r.flight), (r.whole / 1000).toFixed(1)]));
}
