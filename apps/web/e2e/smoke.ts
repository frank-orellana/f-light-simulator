// Smoke test: serves the production build, opens it in a headless browser, starts a free
// flight from the menus and takes off. Fails on any page error or console error, if the 3D
// view is blank, or if the aircraft doesn't move.
//   pnpm --filter @f-light/web smoke     (builds first; needs a Playwright Chromium:
//                                         pnpm --filter @f-light/web exec playwright install chromium)
//   pnpm smoke preview [port]           (against a running pnpm preview and its local API)
//   --browser firefox|webkit             (another engine: playwright install firefox / webkit;
//                                         GitHub runs both on pull requests)
//   --headed                             (a visible window; Firefox needs one for WebGL without a GPU)
// By default the production build is used because it calls no local API or geodata server, so the
// test needs nothing else running. Under Playwright, navigator.webdriver is true and the
// game ignores real controllers (src/input/gamepad.ts), so a plugged-in radio can't interfere.
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit, type Browser } from 'playwright';
import { preview } from 'vite';
import { checkFlight, checkPicture, flyFromWelcome } from './freeFlight.ts';
import { drawWith } from './game.ts';
import { help } from '../../../scripts/help.ts';

help(import.meta.url);

const TIMEOUT_MS = 60_000; // per step: loading the map and models can be slow without a GPU

// Optional files that a copy doesn't have (world tiles are not kept in git) are 404s by
// design, and the game falls back without them. Every other console error counts.
const IGNORED = [/Failed to load resource: the server responded with a status of 404/];

const ENGINES = { chromium, firefox, webkit };
type Engine = keyof typeof ENGINES;

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const option = (name: string) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : '';
};
const engine = (option('--browser') ?? 'chromium') as Engine;
if (!Object.hasOwn(ENGINES, engine)) throw new Error(`unknown --browser ${engine}: use chromium, firefox or webkit`);
const previewOption = option('--preview');
const previewPort = previewOption === undefined ? undefined : previewOption || '4173';
const server = previewPort ? undefined : await preview({ root, logLevel: 'warn', preview: { port: 4317, host: '127.0.0.1' } });
const url = server ? server.resolvedUrls?.local[0] : `http://127.0.0.1:${Number(previewPort)}/`;
if (!url) throw new Error('vite preview gave no URL');

const errors: string[] = [];
let browser: Browser | undefined;
try {
  // On GitHub, with no GPU, SwiftShader: WebGL in software. Firefox
  // and WebKit draw with the system's software OpenGL (Mesa). Headless Firefox has no WebGL
  // without a GPU, so GitHub runs it --headed in a virtual display (xvfb-run).
  browser = await ENGINES[engine].launch({
    headless: !args.includes('--headed'),
    ...(engine === 'chromium' ? { args: drawWith(!!process.env.CI) }
      : engine === 'firefox' ? { firefoxUserPrefs: { 'webgl.force-enabled': true } } : {}),
  });
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(TIMEOUT_MS);
  page.on('pageerror', (err) => errors.push(`page error: ${err.stack ?? err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (!IGNORED.some((re) => re.test(text))) errors.push(`console error: ${text} (${msg.location().url})`);
  });

  let localApi = false;
  page.on('response', (response) => {
    if (response.url().startsWith(url + 'api/v1/') && response.ok() &&
        response.headers()['content-type']?.includes('application/json')) localApi = true;
  });
  await page.goto(url);
  await flyFromWelcome(page);
  await checkPicture(page);
  await checkFlight(page);
  if (previewPort && !localApi) errors.push('no successful game request to the local API');
} catch (err) {
  errors.push(`step failed: ${err instanceof Error ? err.message : String(err)}`);
} finally {
  await browser?.close();
  await server?.close();
}

if (errors.length) {
  console.error(`Smoke test failed in ${engine}:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`Smoke test passed in ${engine}: the picture is drawn and the aircraft flies, with no errors.`);
