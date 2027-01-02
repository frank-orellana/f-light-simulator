// Opens the game in headless Chromium for the tools beside this (bench.ts, shot.ts, prof.ts):
// straight into a parked flight with known settings, through src/dev/bench.ts.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { createServer } from 'vite';
import { isSelfContained } from '@f-light/core/maps';
import { SEASONS } from '@f-light/core/settings';
import { useOwnTemp } from './ownTemp.ts';

useOwnTemp();

export const root = fileURLToPath(new URL('..', import.meta.url));
/** This copy's pictures, builds and profiles; not in git. What devices measured is shared: perfStore.ts. */
export const perf = join(root, '.perf');
const LOAD_MS = 120_000;

/** What Chromium draws with on Windows: Direct3D as players' Chrome does there, or OpenGL, whose shaders it checks as on phones. */
export type Backend = 'd3d11' | 'gl';

/**
 * Chromium's options to draw with this computer's GPU, or with its processor (software): without any, it draws the
 * game with the processor, on 9 of 16 cores.
 */
export const drawWith = (software: boolean, backend: Backend = 'd3d11') => (software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] : ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info', ...(process.platform === 'win32' ? [`--use-angle=${backend}`] : [])]);

export const launch = (software = false, backend?: Backend) => chromium.launch({ args: drawWith(software, backend) });

/**
 * Fills a USB phone's screen with a page of as many pixels as `view`, in the screen's own shape:
 * any other shape leaves part of it unpainted, or out of sight. Lock the phone first, which
 * turns it to landscape (`pnpm devices lock`).
 */
export async function phoneView(page: Page, view: { width: number; height: number; deviceScaleFactor: number; mobile: boolean }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  // Not outerWidth: that counts the strip beside the camera, where no page is drawn.
  const screen = await page.evaluate(() => {
    const { width, height, scale } = visualViewport!;
    return { width: width * scale, height: height * scale };
  });
  if (view.width > view.height && screen.width < screen.height) throw new Error('The phone is upright: take its lock first (pnpm devices lock SERIAL), which turns it.');
  const grow = Math.sqrt(view.width * view.height / (screen.width * screen.height));
  const width = Math.round(screen.width * grow), height = Math.round(screen.height * grow);
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...view, width, height, scale: 1 / grow });
  console.log(`# Page ${width}x${height}, filling the phone's screen`);
}

/**
 * A dev server of our own (the game's, or a tool's by its folder) on a free port: quicker than a build, and functions
 * keep their names. Vite would print the page's whole console when an agent starts it: a flood, and slow.
 */
export async function devServer(at = root) {
  const server = await createServer({ root: at, logLevel: 'error', server: { port: 5300, host: '127.0.0.1', hmr: false, watch: null, forwardConsole: false } });
  await server.listen();
  return { url: server.resolvedUrls!.local[0], close: () => server.close() };
}

/** --season, refused when the game has no such one: it would quietly show another. */
export function knownSeason(name: string) {
  if (!(SEASONS as string[]).includes(name)) throw new Error(`Not a season: ${name}. There are ${SEASONS.join(' and ')}.`);
  return name;
}

export interface GameOptions {
  preset: string; aircraft: string; season: string; map?: string; size?: { width: number; height: number };
  tree_set?: string; tree_near?: string;
}
/** world: with the world's tiles from this computer's places server, for a map that is little without them. */
type OpenOptions = GameOptions & { world?: boolean };

/** Not every copy has the world's tiles, and the internet varies: none for any run. Nor the API. */
export const withoutWorld = (page: Page, url: string) =>
  page.route((to) => !to.href.startsWith(url) || /^\/(tiles|places-dev|api)\//.test(to.pathname), (route) => route.fulfill({ status: 404, body: '' }));

/**
 * A page with the flight loaded and globalThis.__bench ready. broken rejects on a page error:
 * one can stop the game's frames, and whoever waits for them.
 */
export async function openGame(browser: Browser, url: string, { size = { width: 1600, height: 900 }, world, ...options }: OpenOptions, tab?: Page) {
  const page: Page = tab ?? await browser.newPage({ locale: 'en-US', viewport: size });
  page.setDefaultTimeout(LOAD_MS);
  const broken = new Promise<never>((_, reject) => {
    page.on('pageerror', (err) => reject(new Error(`Page error: ${err.stack ?? err.message}`)));
  });
  broken.catch(() => {});
  if (!world) await withoutWorld(page, url);
  const query = new URLSearchParams({ bench: 'manual', ...options });
  await page.goto(`${url}?${query}`);
  await Promise.race([page.waitForFunction('globalThis.__bench'), broken]);
  // The game opens its usual map in place of one it can't find, with the asked map's scenes: wrong, and no error.
  if (world && options.map && !isSelfContained(options.map)) {
    const maps = await page.evaluate<string[]>("Promise.all(['index', 'drafts'].map((list) => fetch(`places-dev/${list}.json`).then((res) => (res.ok ? res.json() : { places: [] })))).then((lists) => lists.flatMap(({ places }) => places.map((place) => place.slug)))");
    if (!maps.includes(options.map)) throw new Error(`The places server has no map ${options.map}; it has ${maps.join(', ') || 'none, or does not answer'}`);
  }
  const names = await page.evaluate<string[]>('globalThis.__bench.names');
  /** Calls __bench[method](arg) in the page. */
  const call = <T>(method: string, arg?: unknown) =>
    Promise.race([page.evaluate<T>(`globalThis.__bench.${method}(${arg === undefined ? '' : JSON.stringify(arg)})`), broken]);
  return { page, names, call };
}
