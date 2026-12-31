// Plays the game's controller screens, and the controller manager, with a controller the computer
// really sees: a Pico 2 W posing as a RadioMaster Pocket (docs/TOOLS.md, Virtual controller). For what
// pnpm playthrough's pretend controller, made inside the page, cannot show: each browser's own ids
// and axis order, and a cable pulled out. The browsers are hidden, and other controllers left out.
//   pnpm controllers virtual                        everything, in Chromium and Firefox
//   pnpm controllers virtual guided unplug          only these: inputs, known, guided, unplug,
//                                                  capture, record
//   pnpm controllers virtual --browser firefox
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { BrowserMapping } from '@f-light/core/controllers/db';
import { SHIPPED_DB } from '@f-light/core/controllers/shipped';
import { chromium, firefox, type Page } from 'playwright';
import { devServer, withoutWorld } from '../../../web/e2e/game.ts';
import { flyFromWelcome } from '../../../web/e2e/freeFlight.ts';
import { help } from '../../../../scripts/help.ts';
import { connectPico, KEY, type Pose } from './pico.ts';

help(import.meta.url);
const { values: args, positionals } = parseArgs({ allowPositionals: true, options: { browser: { type: 'string' } } });
const BROWSERS = { chromium, firefox };
type BrowserName = keyof typeof BROWSERS;
if (args.browser && !(args.browser in BROWSERS)) throw new Error(`--browser is one of ${Object.keys(BROWSERS).join(', ')}`);

const AXES = 8, BUTTONS = 24;
/** The radio's channels, from 0 (EdgeTX's usual order), with forward and right as 1. */
const ROLL = 0, PITCH = 1, POWER = 2, YAW = 3, SA = 4, SWITCH = 6;
const SLOW = 15_000;

const pico = await connectPico();
const check = (right: boolean, wrong: string) => { if (!right) throw new Error(wrong); };
const press = (page: Page, words: string | RegExp, within = 'button') =>
  page.locator(within).filter({ hasText: words, visible: true }).first().click({ timeout: SLOW });
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('f-light.profile') ?? '');

interface Seen { id: string; mapping: string; axes: number[]; down: number[]; buttons: number }
const seen = (page: Page) => page.evaluate(() => navigator.getGamepads().flatMap((g): Seen[] => (g ? [{
  id: g.id, mapping: g.mapping, axes: [...g.axes], down: g.buttons.flatMap((b, i) => (b.pressed ? [i] : [])), buttons: g.buttons.length,
}] : [])));

/** A browser lists a controller only once a page has asked for it and then one of its buttons went down. */
async function wake(page: Page) {
  const until = Date.now() + SLOW;
  while (!(await seen(page)).length) {
    if (Date.now() > until) throw new Error('the browser never lists the controller');
    await pico.pose({ down: [0] });
    await page.waitForTimeout(80);
    await pico.pose({});
    await page.waitForTimeout(80);
  }
}

/** The page reads what is wanted, within a second. */
async function reads(page: Page, pose: Pose, wanted: (pad: Seen) => boolean, what: string) {
  await pico.pose(pose);
  const until = Date.now() + 1000;
  let pad: Seen | undefined;
  do {
    [pad] = await seen(page);
    if (pad && wanted(pad)) return;
    await page.waitForTimeout(15);
  } while (Date.now() < until);
  throw new Error(`${what}: the browser reads axes ${pad?.axes.map((v) => v.toFixed(2)).join(' ')}, buttons ${pad?.down.join(' ') || 'none'}`);
}

/** Every channel arrives as its own axis or button, and moves no other. */
async function inputs(page: Page) {
  await wake(page);
  const [pad] = await seen(page);
  check(new RegExp(KEY.replace(':', '.*')).test(pad.id) && pad.id.includes('Radiomaster Pocket Joystick'), `its id is "${pad.id}"`);
  check(pad.mapping === '' && pad.axes.length === AXES && pad.buttons === BUTTONS, `it has ${pad.axes.length} axes and ${pad.buttons} buttons, mapping "${pad.mapping}"`);
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  for (let axis = 0; axis < AXES; axis++) {
    for (const to of [-1, 0, 1]) {
      await reads(page, { axes: { [axis]: to } }, (p) => !p.down.length && p.axes.every((v, i) => near(v, i === axis ? to : i === POWER ? -1 : 0)), `channel ${axis + 1} at ${to}`);
    }
  }
  for (let b = 0; b < BUTTONS; b++) await reads(page, { down: [b] }, (p) => p.down.join() === String(b), `button ${b + 1}`);
}

const STICKS: { does: string; axes: Record<number, number>; control: string; way: 1 | -1 }[] = [
  { does: 'left stick forward is more power', axes: { [POWER]: 1 }, control: 'Power', way: 1 },
  { does: 'left stick right is yaw right', axes: { [YAW]: 1 }, control: 'Yaw', way: 1 },
  { does: 'right stick right is roll right', axes: { [ROLL]: 1 }, control: 'Roll', way: 1 },
  { does: 'right stick forward is nose down', axes: { [PITCH]: 1 }, control: 'Pitch', way: -1 },
];
/** In the open setup, each stick drives its control the right way. */
async function sticksRight(page: Page, when: string, sticks = STICKS) {
  for (const { does, axes, control, way } of sticks) {
    await pico.pose({ axes });
    const value = page.locator('.cs .row').filter({ hasText: control }).first().locator('.value');
    const until = Date.now() + 5000;
    let now = NaN;
    while (!((now = Number(await value.innerText({ timeout: SLOW }))) * way > 0.8) && Date.now() < until) await page.waitForTimeout(50);
    check(now * way > 0.8, `${when}: ${does}, but ${control} reads ${now}`);
  }
  await pico.pose({});
}

async function openSetup(page: Page) {
  await press(page, 'Settings');
  await page.locator('.settings[role=dialog] [role=tab]').filter({ hasText: 'Controls' }).first().click();
  await press(page, 'Controller config');
  await page.locator('.cs').waitFor({ timeout: SLOW });
}
async function toMenu(page: Page) {
  await page.getByRole('button', { name: /^Continue/ }).waitFor({ timeout: 60_000 });
  await wake(page);
  await page.getByRole('button', { name: /^Continue/ }).click();
}

/** A radio the game knows is set up at once, its sticks the right way. */
async function known(page: Page) {
  await page.getByRole('button', { name: /^Continue/ }).waitFor({ timeout: 60_000 });
  await wake(page);
  await page.getByText('RadioMaster Pocket connected and set up').waitFor({ timeout: SLOW });
  await page.getByRole('button', { name: /^Continue/ }).click();
  await openSetup(page);
  // Not pitch: the built-in setup's may be reversed, for Frank's own radio to tell (docs/todo/controllers.md).
  await sticksRight(page, 'its built-in setup', STICKS.filter((s) => s.control !== 'Pitch'));
}

/** The guided calibration from nothing to a saved setup, still right after a reload. */
async function guided(page: Page) {
  await toMenu(page);
  await openSetup(page);
  await press(page, /guided calibration/i, '.cs button');
  const gc = page.locator('.gc'), title = gc.locator('h1'), next = gc.locator('.ft .primary');
  const past = async (was: string) => {
    const until = Date.now() + SLOW;
    while (await title.innerText() === was) {
      if (Date.now() > until) throw new Error(`stuck at "${was}": ${(await gc.innerText()).replace(/\s+/g, ' ').slice(0, 300)}`);
      await page.waitForTimeout(50);
    }
  };
  await next.click();
  const range = await title.innerText();
  for (const to of [-1, 1]) {
    await pico.pose({ axes: { [ROLL]: to, [PITCH]: to, [POWER]: to, [YAW]: to } });
    await page.waitForTimeout(300);
  }
  await pico.pose({});
  await page.waitForTimeout(300);
  if (await title.innerText() === range) await next.click();
  await past(range);
  await past(await title.innerText()); // at rest, read by itself
  for (const [what, axis, to] of [['power', POWER, 1], ['yaw', YAW, 1], ['pitch', PITCH, -1], ['roll', ROLL, 1]] as const) {
    const was = await title.innerText();
    await pico.pose({ axes: { [axis]: to } });
    await gc.locator('.status .got').waitFor({ timeout: SLOW }).catch(async () => { throw new Error(`${what} is not found, at "${was}"; the browser reads ${(await seen(page))[0]?.axes.map((v) => v.toFixed(2)).join(' ')}`); });
    await pico.pose({});
    if (await title.innerText() === was) await next.click({ timeout: 2000 }).catch(() => { /* it went on by itself */ });
    await past(was);
  }
  // "Anything else?" keeps the built-in setup's switches; the flight mode is asked again, on a 3-position
  // switch, an axis on a radio. Then saved, back in the setup.
  const more = await title.innerText(), mode = gc.locator('.card .line').filter({ hasText: 'Flight mode' });
  await mode.locator('.got').waitFor({ timeout: SLOW }).catch(() => { throw new Error('the flight mode it had is not kept'); });
  await mode.getByRole('button', { name: 'Remove', exact: true }).click({ timeout: SLOW });
  await mode.getByRole('button', { name: 'Add', exact: true }).click({ timeout: SLOW });
  for (const to of [-1, 0, 1]) { await pico.pose({ axes: { [SWITCH]: to } }); await page.waitForTimeout(400); }
  await mode.locator('.got').waitFor({ timeout: SLOW }).catch(() => { throw new Error('the flight mode switch is not found'); });
  await next.click();
  await past(more);
  await next.click();
  await gc.waitFor({ state: 'detached', timeout: SLOW });
  check(await page.locator('.cs').isVisible(), 'the guided calibration did not go back to the setup it was opened from');
  check(new RegExp(`"flightMode":\\{[^}]*"channel":${SWITCH}\\b`).test(await stored(page)), 'saved without the flight mode on its switch');
  await page.reload();
  await toMenu(page);
  await openSetup(page);
  await sticksRight(page, 'calibrated and reloaded');
}

/** Its cable pulled out in flight with full power, then back in: it flies again, with nothing asked. */
async function unplug(page: Page) {
  await page.getByRole('button', { name: /^Continue/ }).waitFor({ timeout: 60_000 });
  await wake(page);
  await flyFromWelcome(page);
  await page.waitForTimeout(5000);
  await pico.pose({ axes: { [POWER]: 1 } });
  await page.waitForTimeout(500);
  await pico.unplug(4);
  const until = Date.now() + SLOW;
  while ((await seen(page)).length) { check(Date.now() < until, 'the browser still lists it after it was unplugged'); await page.waitForTimeout(50); }
  await pico.back();
  await wake(page);
  check((await seen(page)).length === 1, `the browser lists ${(await seen(page)).length} controllers after it came back`);
}

/** The controller manager names it, and hears a channel while capturing. */
async function capture(page: Page) {
  await page.getByText('RadioMaster Pocket').first().waitFor({ timeout: 30_000 });
  await wake(page);
  await press(page, 'Open', '.pad-card button');
  await press(page, 'More', '.more summary');
  await press(page, 'Add an input not listed', '.more button');
  // Moved only once it was read at rest: what it reads first is where it rests.
  await page.locator('.capture .chan').filter({ hasText: /Axis 4\s*0\.00/ }).waitFor({ timeout: SLOW });
  await page.waitForTimeout(300);
  await pico.pose({ axes: { [YAW]: 1 } });
  await page.locator('.capture h3').filter({ hasText: /Axis 4\b/ }).waitFor({ timeout: SLOW });
  await pico.pose({});
}

/** Recorded move by move over a mapping whose pitch is the wrong way round: only that changes, and it is saved. */
async function record(page: Page) {
  const db = structuredClone(SHIPPED_DB);
  for (const m of db.mappings) for (const c of m.channels) if (c.input === 'radiomaster-pocket/right-y') delete c.sign;
  await page.route('**/v1/controllers', (route) => route.fulfill({ json: db }));
  const saved: BrowserMapping[] = [];
  await page.route('**/records/mapping*', async (route) => {
    const mapping = route.request().postDataJSON() as BrowserMapping;
    saved.push(mapping);
    await route.fulfill({ json: mapping });
  });
  await page.reload();
  await page.getByText('RadioMaster Pocket').first().waitFor({ timeout: 30_000 });
  await wake(page);
  const up = { [SA]: -1 };
  await pico.pose({ axes: up });
  await press(page, 'Record', '.pad-card button');
  await page.waitForTimeout(300);
  await press(page, 'Start', '.record button');
  const asked = page.locator('.record-step');
  for (const [input, axis, ...ways] of [
    ['Left stick (left/right)', YAW, 1, -1], ['Left stick (up/down)', POWER, 1, -1],
    ['Right stick (left/right)', ROLL, 1, -1], ['Right stick (up/down)', PITCH, 1, -1], ['SA', SA, 1, -1],
  ] as const) {
    await asked.locator('h3').getByText(input, { exact: true }).waitFor({ timeout: SLOW });
    for (const [i, to] of ways.entries()) {
      await asked.locator(`li:nth-child(${i + 1}).on`).waitFor({ timeout: SLOW }).catch(() => { throw new Error(`${input}: move ${i} was not taken`); });
      await pico.pose({ axes: { ...up, [axis]: to } });
    }
  }
  await asked.locator('h3').getByText('SB', { exact: true }).waitFor({ timeout: SLOW });
  await press(page, 'Finish here', '.record button');
  const changes = await page.locator('.record-changes li').allInnerTexts();
  check(changes.length === 1 && /Right stick \(up\/down\)\s*Axis 2, the other way round/.test(changes[0]), `it says this changes: ${changes.join('; ') || 'nothing'}`);
  await press(page, 'Save as tested', '.record button');
  await page.locator('.record').waitFor({ state: 'detached', timeout: SLOW });
  const pitch = saved[0]?.channels.find((c) => c.input === 'radiomaster-pocket/right-y');
  check(saved.length === 1 && pitch?.channel === PITCH && pitch.sign === -1 && pitch.status === 'tested', `saved ${saved.length} mappings, pitch as ${JSON.stringify(pitch)}`);
}

type App = 'game' | 'manager' | 'blank';
/** only: Firefox draws flights too slowly. */
const RUNS: { name: string; app: App; only?: BrowserName; run: (page: Page) => Promise<void> }[] = [
  { name: 'inputs', app: 'blank', run: inputs },
  { name: 'known', app: 'game', run: known },
  { name: 'guided', app: 'game', run: guided },
  { name: 'unplug', app: 'game', only: 'chromium', run: unplug },
  { name: 'capture', app: 'manager', run: capture },
  { name: 'record', app: 'manager', run: record },
];
const unknown = positionals.filter((p) => !RUNS.some((r) => r.name === p));
if (unknown.length) throw new Error(`Nothing is called ${unknown.join(', ')}: ${RUNS.map((r) => r.name).join(', ')}`);
const runs = RUNS.filter((r) => !positionals.length || positionals.includes(r.name));

/** In the page, before its scripts: a person's browser, with no controller but the Pico. */
function onlyPico(key: string) {
  Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); // automation: the game would ignore controllers
  navigator.sendBeacon = () => true; // its telemetry is no player's
  const send = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (what, how) => (String(what).endsWith('/v1/events') ? Promise.resolve(new Response()) : send(what, how));
  const real = navigator.getGamepads.bind(navigator);
  navigator.getGamepads = () => real().filter((g) => g && new RegExp(key.replace(':', '.*')).test(g.id));
}

const servers = new Map<App, Awaited<ReturnType<typeof devServer>>>();
const failed: string[] = [];
try {
  for (const app of new Set(runs.map((r) => r.app))) {
    if (app !== 'blank') servers.set(app, await devServer(fileURLToPath(new URL(app === 'game' ? '../../../web' : '../../game-controllers', import.meta.url))));
  }
  for (const browserName of Object.keys(BROWSERS) as BrowserName[]) {
    if (args.browser && args.browser !== browserName) continue;
    const browser = await BROWSERS[browserName].launch(browserName === 'chromium' ? { args: ['--enable-gpu', '--ignore-gpu-blocklist'] } : {});
    try {
      for (const { name, app, only, run } of runs) {
        if (only && only !== browserName) continue;
        const started = Date.now();
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'en-US' });
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(err.message));
        await page.addInitScript(onlyPico, KEY);
        let wrong = '';
        try {
          await pico.pose({});
          const url = servers.get(app)?.url ?? 'http://localhost:5999/';
          if (app === 'blank') await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Pico</title>' }));
          else await withoutWorld(page, url);
          if (app === 'manager') await page.route('**/v1/controllers', (route) => route.fulfill({ json: SHIPPED_DB }));
          await page.goto(url);
          await run(page);
        } catch (err) { wrong = (err as Error).message.split('\n')[0]; }
        if (errors.length) wrong = [wrong, `page error: ${errors[0]}`].filter(Boolean).join('; ');
        const title = `${browserName}: ${name}`;
        console.log(`${wrong ? 'FAIL' : 'ok  '} ${title.padEnd(20)} ${((Date.now() - started) / 1000).toFixed(0).padStart(3)} s${wrong ? `\n       ${wrong}` : ''}`);
        if (wrong) { failed.push(title); await page.screenshot({ path: fileURLToPath(new URL(`../.perf/${browserName}-${name}.png`, import.meta.url)) }).catch(() => { /* no picture */ }); }
        await page.close();
      }
    } finally { await browser.close(); }
  }
} finally {
  for (const server of servers.values()) await server.close();
  await pico.close();
}
if (failed.length) { console.error(`\nFailed: ${failed.join(', ')}. Pictures: apps/tools/virtual-controller/.perf`); process.exitCode = 1; }
