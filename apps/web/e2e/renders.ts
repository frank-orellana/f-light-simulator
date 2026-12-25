// Visits the game's screens and flies with pretend controllers whose sticks never rest, then the
// controller app, and fails if a part of the interface that should rest renders every frame
// (src/dev/renderGuard.ts names it), or if a dropdown is written to while nobody touches it.
//   pnpm renders                      the game and the controller app
//   pnpm renders game                 one of them: game, controllers
// Options: --browser firefox (once `playwright install firefox`; it draws in software, so some
// flights are too slow to tell and count as failed; the menus do not), --shots (a picture of each
// screen in apps/web/.perf/renders).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { firefox, type Browser, type Page } from 'playwright';
import { SEED_DB } from '@f-light/core/controllers/seed';
import { help } from '../../../scripts/help.ts';
import { defaultProfile } from '@f-light/core/profile';
import { PER_SECOND, type RenderReport } from '../src/dev/renderGuard.ts';
import { devServer, launch, perf, root, withoutWorld } from './game.ts';

help(import.meta.url);

const { values: args, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: { browser: { type: 'string', default: 'chromium' }, shots: { type: 'boolean' } },
});
if (!['chromium', 'firefox'].includes(args.browser)) throw new Error(`Not a browser this knows: ${args.browser}`);

/** The guard needs a component to be busy for 2 s; a screen is watched a little longer. */
const WATCH_MS = 3300;
const MIN_FPS = 1.3 * PER_SECOND;
interface Flight { name: string; aircraft: string; menu: (string | RegExp)[]; views: number }
const free = (aircraft: string): Flight => ({ name: `flying ${aircraft}`, aircraft, menu: [/Free flight/], views: 3 });
/** Flown side by side: a row each. menu: what is pressed in the start menu before Fly. */
const FLIGHTS: Flight[][] = [
  [free('cadet'), free('heliTrainer'), { name: 'a lesson', aircraft: 'cadet', menu: ['Guided lessons', 'How to fly'], views: 1 }],
  [free('tourer'), free('racer'), { name: 'a race', aircraft: 'racer', menu: ['against the clock'], views: 1 }],
];
const shots = join(perf, 'renders');
const problems: string[] = [];
let screens = 0;

/** __writes: frames in which something was written to a dropdown. */
interface Pretend { __writes: number; __renderReports?: RenderReport[] }

/** In the page, before its scripts: a radio and a gamepad with moving sticks, and a count of what
 *  is written to dropdowns. */
function pretend(isFirefox: boolean) {
  Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); // automation: the game would ignore controllers
  const pad = (id: string, index: number, mapping: string, axes: number, buttons: number) => ({
    id, index, mapping, connected: true, timestamp: 0, axes: Array<number>(axes).fill(0),
    buttons: Array.from({ length: buttons }, () => ({ pressed: false, touched: false, value: 0 })),
  });
  const pads = [
    pad(isFirefox ? '1209-4f54-Radiomaster Pocket Joystick' : 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)', 0, '', 8, 24),
    pad('xinput', 1, 'standard', 4, 17),
  ];
  navigator.getGamepads = () => {
    for (const p of pads) p.axes = p.axes.map((v, i) => (i < 4 ? Math.sin(performance.now() / 700 + i) * 0.4 : v));
    return pads as unknown as Gamepad[];
  };
  const page = globalThis as unknown as Pretend;
  page.__writes = 0;
  // By frame, as a dropdown appearing writes each of its options once.
  let counted = false;
  const wrote = () => {
    if (counted) return;
    counted = true;
    page.__writes++;
    requestAnimationFrame(() => { counted = false; });
  };
  for (const { prototype } of [HTMLOptionElement, HTMLSelectElement]) {
    for (const name of ['value', 'disabled', 'selected', 'selectedIndex']) {
      const property = Object.getOwnPropertyDescriptor(prototype, name);
      if (!property?.set) continue;
      const { set } = property;
      Object.defineProperty(prototype, name, { ...property, set(v) { wrote(); set.call(this, v); } });
    }
  }
  addEventListener('DOMContentLoaded', () => new MutationObserver((list) => {
    for (const { target } of list) if ((target instanceof Element ? target : target.parentElement)?.closest('select')) wrote();
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }));
}

async function open(browser: Browser, url: string) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  page.setDefaultTimeout(90_000);
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  await page.addInitScript(pretend, args.browser === 'firefox');
  await withoutWorld(page, url);
  return page;
}

/** Clicks the first visible button (or `within`) with these words; without it the screen changed, and this tool with it. */
async function press(page: Page, words: string | RegExp, within = 'button') {
  await page.locator(within).filter({ hasText: words, visible: true }).first().click({ timeout: 20_000 });
  await page.waitForTimeout(500);
}

const guardOn = (page: Page) => page.waitForFunction(() => (globalThis as unknown as Pretend).__renderReports);

async function watch(page: Page, screen: string) {
  await page.evaluate(() => { const p = globalThis as unknown as Pretend; p.__renderReports!.length = 0; p.__writes = 0; });
  const { reports, writes, fps } = await page.evaluate(async (ms) => {
    let frames = 0, on = true;
    const count = () => { frames++; if (on) requestAnimationFrame(count); };
    requestAnimationFrame(count);
    await new Promise((resolve) => { setTimeout(resolve, ms); });
    on = false;
    const p = globalThis as unknown as Pretend;
    return { reports: p.__renderReports!, writes: p.__writes, fps: Math.round(frames / (ms / 1000)) };
  }, WATCH_MS);
  if (args.shots) await page.screenshot({ path: join(shots, `${screen.replace(/\W+/g, '-')}.png`) });
  const found = reports.map((r) => `${r.component} ${r.problem === 'select' ? 'holds a <select> and ' : ''}renders ${r.perSecond} times a second${r.cause ? `, last because of "${r.cause}"` : ''} (${r.file ?? '?'})`);
  // A few writes are a screen still filling in; one a frame is not.
  if (writes / (WATCH_MS / 1000) > 5) found.push(`dropdowns are written to ${Math.round(writes / (WATCH_MS / 1000))} times a second`);
  // Slower than the guard's limit, a component rendering every frame would pass unseen.
  if (fps < MIN_FPS) found.push(`only ${fps} frames a second: too slow to tell`);
  screens++;
  console.log(`${found.length ? 'FAIL' : 'ok  '} ${screen}${found.map((f) => `\n       ${f}`).join('')}`);
  problems.push(...found.map((f) => `${screen}: ${f}`));
}

async function menus(browser: Browser, url: string) {
  const page = await open(browser, url);
  await page.goto(url);
  await press(page, 'Continue');
  await guardOn(page);
  if (await page.getByRole('button', { name: 'Later' }).isVisible()) await press(page, 'Later');
  await watch(page, 'game: start menu');
  await press(page, 'Settings');
  await watch(page, 'game: settings');
  await press(page, 'Controls');
  await watch(page, 'game: settings, controls');
  await press(page, 'Controller config');
  for (const tab of ['Controls', 'Setup', 'Raw']) {
    await press(page, tab, '.cs [role=tab]');
    await watch(page, `game: controller setup, ${tab}`);
  }
  await page.locator('.cs .accent').first().click();
  await page.locator('.gc').first().waitFor();
  await watch(page, 'game: controller setup, step by step');
  await page.close();
}

/** Each aircraft with every readout on, from each of its views. */
async function flights(browser: Browser, url: string, list: Flight[]) {
  for (const { name, aircraft, menu, views } of list) {
    const page = await open(browser, url);
    const profile = defaultProfile();
    Object.assign(profile, { flight: { aircraft, mode: 'freeflight', map: 'marshfield' }, showWelcome: false });
    for (const item of Object.keys(profile.osd.show)) Object.assign(profile.osd.show, { [item]: true });
    await page.addInitScript((text) => { localStorage.setItem('f-light.profile', text); }, JSON.stringify(profile));
    await page.goto(url);
    for (const words of menu) await press(page, words);
    const fly = page.locator('button.fly');
    await fly.click();
    await fly.waitFor({ state: 'detached' });
    await guardOn(page);
    for (let view = 1; view <= views; view++) {
      await watch(page, `game: ${name}, view ${view}`);
      await page.keyboard.press('KeyV');
    }
    await page.keyboard.press('Escape');
    await watch(page, `game: ${name}, paused`);
    await page.close();
  }
}

async function game(browser: Browser) {
  const server = await devServer();
  try {
    await Promise.all([menus(browser, server.url), ...FLIGHTS.map((list) => flights(browser, server.url, list))]);
  } finally {
    await server.close();
  }
}

async function controllers(browser: Browser) {
  // Beside the game's server in one process, scoped styles of shared components can be missing in
  // its pictures (Vite's Vue plugin shares its cache); what renders is the same.
  const server = await devServer(join(root, '../tools/game-controllers'));
  try {
    const page = await open(browser, server.url);
    await page.route('**/v1/controllers', (route) => route.fulfill({ json: SEED_DB }));
    await page.goto(server.url);
    await guardOn(page);
    await page.waitForSelector('.pad-card');
    await watch(page, 'controllers: list');
    await press(page, 'Record', '.pad-card button');
    await press(page, 'Start', '.record button');
    await watch(page, 'controllers: recording');
    await page.goto(server.url);
    await press(page, 'Open', '.pad-card button');
    await watch(page, 'controllers: a controller');
    await press(page, /./, '.inputs-table button.name');
    await watch(page, 'controllers: an input');
    await press(page, '✕', 'dialog[open] button');
    await press(page, /./, '.inputs-table button.cell');
    await watch(page, 'controllers: where an input arrives');
    await page.goto(server.url);
    await press(page, 'Xbox-style controller', 'button.card');
    await watch(page, 'controllers: an Xbox-style pad');
    await page.goto(server.url);
    await press(page, 'Open', '.pad-card button');
    await press(page, 'More', '.more summary');
    await press(page, 'Add an input not listed', '.more button');
    await watch(page, 'controllers: capture');
    await page.close();
  } finally {
    await server.close();
  }
}

const RUNS: Record<string, (browser: Browser) => Promise<void>> = { game, controllers };
const names = positionals.length ? positionals : Object.keys(RUNS);
for (const name of names) if (!(name in RUNS)) throw new Error(`No ${name}; there are ${Object.keys(RUNS).join(', ')}`);
if (args.shots) mkdirSync(shots, { recursive: true });
const browser = args.browser === 'firefox' ? await firefox.launch() : await launch();
try {
  await Promise.all(names.map((name) => RUNS[name](browser)));
} catch (err) {
  problems.push(err instanceof Error ? err.message : String(err));
  console.error(err);
} finally {
  await browser.close();
}
console.log(problems.length ? `\n${problems.length} problems in ${screens} screens` : `\nNothing renders that should rest, in ${screens} screens`);
process.exit(problems.length ? 1 : 0);
