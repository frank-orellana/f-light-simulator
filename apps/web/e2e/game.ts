// Opens the game in headless Chromium for the tools beside this (bench.ts, shot.ts, prof.ts):
// straight into a parked flight with known settings, through src/dev/bench.ts.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { createServer } from 'vite';

export const root = fileURLToPath(new URL('..', import.meta.url));
/** This copy's pictures, builds and profiles; not in git. What devices measured is shared: perfStore.ts. */
export const perf = join(root, '.perf');
const LOAD_MS = 120_000;

/** Chromium drawing with this computer's GPU, or with its processor (software). */
export const launch = (software = false) => chromium.launch({
  args: software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] : ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
});

/** A dev server of our own (the game's, or a tool's by its folder) on a free port: quicker than a build, and functions keep their names. */
export async function devServer(at = root) {
  const server = await createServer({ root: at, logLevel: 'error', server: { port: 5300, host: '127.0.0.1', hmr: false, watch: null } });
  await server.listen();
  return { url: server.resolvedUrls!.local[0], close: () => server.close() };
}

export interface GameOptions {
  preset: string; aircraft: string; season: string; map?: string; size?: { width: number; height: number };
  tree_set?: string;
}

/** Not every copy has the world's tiles, and the internet varies: none for any run. Nor the API. */
export const withoutWorld = (page: Page, url: string) =>
  page.route((to) => !to.href.startsWith(url) || /^\/(tiles|places-dev|api)\//.test(to.pathname), (route) => route.fulfill({ status: 404, body: '' }));

/**
 * A page with the flight loaded and globalThis.__bench ready. broken rejects on a page error:
 * one can stop the game's frames, and whoever waits for them.
 */
export async function openGame(browser: Browser, url: string, { size = { width: 1600, height: 900 }, ...options }: GameOptions, tab?: Page) {
  const page: Page = tab ?? await browser.newPage({ locale: 'en-US', viewport: size });
  page.setDefaultTimeout(LOAD_MS);
  const broken = new Promise<never>((_, reject) => {
    page.on('pageerror', (err) => reject(new Error(`Page error: ${err.stack ?? err.message}`)));
  });
  broken.catch(() => {});
  await withoutWorld(page, url);
  const query = new URLSearchParams({ bench: 'manual', ...options });
  await page.goto(`${url}?${query}`);
  await Promise.race([page.waitForFunction('globalThis.__bench'), broken]);
  const names = await page.evaluate<string[]>('globalThis.__bench.names');
  /** Calls __bench[method](arg) in the page. */
  const call = <T>(method: string, arg?: unknown) =>
    Promise.race([page.evaluate<T>(`globalThis.__bench.${method}(${arg === undefined ? '' : JSON.stringify(arg)})`), broken]);
  return { page, names, call };
}
