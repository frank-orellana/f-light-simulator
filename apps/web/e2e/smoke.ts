// Smoke test: serves the production build, opens it in headless Chromium, starts a free
// flight from the menus and lets it fly for a few seconds. Fails on any page error or
// console error, or if the 3D view can't be drawn.
//   pnpm --filter @f-light/web smoke     (builds first; needs a Playwright Chromium:
//                                         pnpm --filter @f-light/web exec playwright install chromium)
// The production build is used because it calls no local API or geodata server, so the
// test needs nothing else running. Under Playwright, navigator.webdriver is true and the
// game ignores real controllers (src/input/gamepad.ts), so a plugged-in radio can't interfere.
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import { preview } from 'vite';

const FLY_MS = 5000; // how long to fly before checking
const TIMEOUT_MS = 60_000; // per step: loading the map and models can be slow without a GPU

// Optional files that a copy doesn't have (world tiles are not kept in git) are 404s by
// design, and the game falls back without them. Every other console error counts.
const IGNORED = [/Failed to load resource: the server responded with a status of 404/];

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await preview({ root, logLevel: 'warn', preview: { port: 4317, host: '127.0.0.1' } });
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error('vite preview gave no URL');

const errors: string[] = [];
let browser: Browser | undefined;
try {
  // SwiftShader: WebGL in software, so the test runs on machines without a GPU too.
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(TIMEOUT_MS);
  page.on('pageerror', (err) => errors.push(`page error: ${err.stack ?? err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (!IGNORED.some((re) => re.test(text))) errors.push(`console error: ${text} (${msg.location().url})`);
  });

  await page.goto(url);
  // A new player: the welcome screen, then the start menu on the flight modes.
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByRole('button', { name: /Free flight/ }).click();
  const flyButton = page.getByRole('button', { name: 'Fly', exact: true });
  await flyButton.click();
  // The start menu closes once the map and aircraft are loaded and the flight starts.
  await flyButton.waitFor({ state: 'detached' });
  await page.waitForTimeout(FLY_MS);

  if (await page.locator('.graphics-error').isVisible()) errors.push('the 3D view could not be drawn (graphics error shown)');
  if (!(await page.locator('canvas').isVisible())) errors.push('no canvas on the page');
} catch (err) {
  errors.push(`step failed: ${err instanceof Error ? err.message : String(err)}`);
} finally {
  await browser?.close();
  await server.close();
}

if (errors.length) {
  console.error(`Smoke test failed:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  process.exit(1);
}
console.log('Smoke test passed: free flight started with no errors.');
