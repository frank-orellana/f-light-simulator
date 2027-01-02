// Opens every screen of the game on a small phone, upright and on its side, and on a small computer, in English and
// Spanish, and looks for what is cut off, covered, overlaps or is smaller than a finger (44 px), and for what Tab or a
// pretend gamepad's d-pad cannot reach. The faults known are in layoutFaults.json: only new ones fail. It says
// nothing about how a screen looks, nor about what the 3D view shows.
//   node apps/web/e2e/layouts.ts                     all of it
//   node apps/web/e2e/layouts.ts --lang es settings  Spanish alone, the screens whose name has this
// Options: --device phone or computer (one of the two: on GitHub each has a machine);
//   --update (puts layoutFaults.json right for what was looked at: read what it adds before you commit it),
//   --pictures DIR (a picture of each screen; --marks: with a red frame round each fault).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright';
import { defaultProfile, type Profile } from '@f-light/core/profile';
import { withPreset } from '@f-light/core/settings';
import { help } from '../../../scripts/help.ts';
import { devServer, launch, root, withoutWorld } from './game.ts';
import { auditTools, type AuditTools, type Control, type Fault } from './layoutAudit.ts';
import { compare, nameOf, updated, type Faults } from './layoutFaults.ts';

help(import.meta.url);
const { positionals, values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'), allowPositionals: true,
  options: { lang: { type: 'string' }, device: { type: 'string' }, update: { type: 'boolean' }, pictures: { type: 'string' }, marks: { type: 'boolean' } },
});
const LIST = join(root, 'e2e/layoutFaults.json');
const known = JSON.parse(readFileSync(LIST, 'utf8')) as Faults;
const LANGUAGES = (['en', 'es'] as const).filter((lang) => !args.lang || args.lang === lang);
if (!LANGUAGES.length) throw new Error(`Not a language this knows: ${args.lang}`);
/** A phone is opened once and turned: each opening loads a map, without a graphics card on GitHub. */
const DEVICES = [
  { name: 'phone', touch: true, sizes: [{ width: 360, height: 640 }, { width: 844, height: 390 }] },
  { name: 'computer', touch: false, sizes: [{ width: 1280, height: 720 }] },
].filter(({ name }) => !args.device || args.device === name);
if (!DEVICES.length) throw new Error(`Not a device this knows: ${args.device}`);
const sizeName = (s: { width: number; height: number }) => `${s.width}x${s.height}`;
const SLOW = process.env.CI ? 90_000 : 30_000;
/** Known controllers are listed by system: GitHub's Linux would have none for this one. */
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

interface Pretend { __down: number[]; __reads: number; __audit: AuditTools }
/** In the page, before its scripts: the welcome stays. It goes by itself after 3 s, unless a key is pressed in it. */
function holdWelcome() {
  new MutationObserver((_, watch) => {
    const card = document.querySelector('.welcome [role=dialog]');
    if (!card) return;
    watch.disconnect();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    card.closest('.welcome')!.classList.add('held');
  }).observe(document, { childList: true, subtree: true });
}
/**
 * In the page, before its scripts: the strip along the bottom stays until it is answered, as with the mouse over it. A note on a
 * controller goes by itself after some seconds, so by chance a screen was seen with it or without. asks: the server has the player asked about usage reports.
 */
function holdStrip(asks: boolean) {
  new MutationObserver(() => {
    const strip = document.querySelector('section.strip');
    if (strip && !Object.hasOwn(strip, 'matches')) Object.assign(strip, { matches: (selector: string) => selector === ':hover' || Element.prototype.matches.call(strip, selector) });
  }).observe(document, { childList: true, subtree: true });
  const media = matchMedia, send = fetch;
  globalThis.matchMedia = (query) => media.call(globalThis, query === '(hover: hover)' ? 'all' : query);
  globalThis.fetch = (what, how) => (String(what).endsWith('/v1/usage/ask-first') ? Promise.resolve(Response.json({ ask: asks })) : send.call(globalThis, what, how));
}
/** In the page, before its scripts: a gamepad at rest, whose buttons are in __down. known: one that the game has a set-up for. */
function pretend(known: boolean) {
  Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); // automation: the game would ignore controllers
  const page = globalThis as unknown as Pretend;
  page.__down = [];
  page.__reads = 0;
  navigator.sendBeacon = () => true; // its telemetry is no player's
  navigator.getGamepads = () => (page.__reads++, [{
    id: known ? 'Xbox 360 Controller (XInput STANDARD GAMEPAD)' : 'Long Name USB Flight Stick (Vendor: 0e0f Product: 1234)', index: 0, mapping: known ? 'standard' : '' as GamepadMappingType, connected: true, timestamp: performance.now(), axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: page.__down.includes(i), touched: false, value: page.__down.includes(i) ? 1 : 0 })),
  }]) as unknown as Gamepad[];
}
const faultsIn = (page: Page) => page.evaluate(() => (globalThis as unknown as Pretend).__audit.audit());
const controlsIn = (page: Page) => page.evaluate(() => (globalThis as unknown as Pretend).__audit.controls());
const focused = (page: Page) => page.evaluate(() => (globalThis as unknown as Pretend).__audit.focused());

/** What the screen shows once it has stopped moving: the same twice. */
async function settled(page: Page): Promise<Fault[]> {
  let last = '';
  for (let tries = 0; ; tries++) {
    // Frames, not time: a slow computer has not laid the page out again yet.
    await page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); });
    const found = await faultsIn(page), now = JSON.stringify(found.map(({ kind, id }) => kind + id));
    if (now === last || tries === 12) return found;
    last = now;
    await page.waitForTimeout(150);
  }
}
/** By Tab alone, once round. */
async function unreachedByTab(page: Page): Promise<Control[]> {
  const all = await controlsIn(page), left = new Map(all.map((c) => [c.id, c]));
  for (let i = 0, idle = 0; i < all.length * 2 + 20 && left.size && idle < all.length + 20; i++) {
    await page.keyboard.press('Tab');
    const at = await focused(page);
    idle = at && left.delete(at.id) ? 0 : idle + 1;
  }
  return [...left.values()];
}
const DPAD = [13, 15, 12, 14];
/** By the d-pad alone, from wherever it starts: each way from each control it gets to. */
async function unreachedByPad(page: Page): Promise<Control[]> {
  const all = await controlsIn(page), left = new Map(all.map((c) => [c.id, c]));
  /** All in the page: one call to it takes longer than a frame. */
  const press = (from: string | undefined, button: number) => page.evaluate(async ([id, b]) => {
    const game = globalThis as unknown as Pretend;
    /** Two frames in which the game read the gamepad: a busy one may leave some out. */
    const read = async () => {
      for (let seen = 0, frames = 0, last = game.__reads; seen < 2 && frames < 100; frames++) {
        await new Promise(requestAnimationFrame);
        if (game.__reads > last) seen++;
        last = game.__reads;
      }
    };
    if (id) game.__audit.focus(id as string);
    const from = game.__audit.focused()?.id;
    game.__down = [b as number];
    // Let go as soon as it has moved: held for longer it goes on to the next, and a slow computer's frames are long.
    for (let seen = 0, frames = 0, last = game.__reads; seen < 3 && frames < 100 && game.__audit.focused()?.id === from; frames++) {
      await new Promise(requestAnimationFrame);
      if (game.__reads > last) seen++;
      last = game.__reads;
    }
    game.__down = [];
    await read();
    return game.__audit.focused();
  }, [from, button] as const);
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  const first = await press(undefined, DPAD[0]) ?? await press(undefined, DPAD[0]);
  if (!first) return all;
  // On from the one just reached, as a player goes: most presses get somewhere new. Back to an earlier one where none does.
  const been = new Set([first.id]), way: { from: Control; tries: number[] }[] = [];
  /** Left and right change a slider or a list: they lead nowhere, and would change the settings. */
  const reach = (from: Control) => { been.add(from.id); left.delete(from.id); way.push({ from, tries: from.slides ? [13, 12] : [...DPAD] }); };
  reach(first);
  while (way.length && left.size) {
    const { from, tries } = way.at(-1)!, button = tries.shift();
    if (button === undefined) { way.pop(); continue; }
    const to = await press(from.id, button);
    if (to && !been.has(to.id)) reach(to);
  }
  return [...left.values()];
}

/** One that is not listed has to be there twice: on a busy computer a screen can be caught between two states. */
async function twice<T>(look: () => Promise<T[]>, same: (one: T) => string, listed: (one: T) => boolean): Promise<T[]> {
  const first = await look();
  if (first.every(listed)) return first;
  const again = new Set((await look()).map(same));
  return first.filter((one) => listed(one) || again.has(same(one)));
}

const click = async (page: Page, selector: string, nth = 0) => {
  await page.locator(selector).filter({ visible: true }).nth(nth).click({ timeout: SLOW });
  await page.waitForTimeout(200);
};
const STRIP = 'section.strip', NOTE = `${STRIP} button`; // on a new controller: its set-up, looks right, later
type Open = (page: Page, noted?: boolean) => Promise<unknown>;
/** The menu's first page, the note on the new controller answered, or the strip left as it is. */
const toModes: Open = async (page, noted) => {
  await page.locator('.start').waitFor();
  await page.locator(NOTE).first().waitFor();
  if (!noted) {
    await click(page, NOTE, 1);
    await page.locator(STRIP).waitFor({ state: 'detached' });
  }
  const modes = page.locator('.start .modes').filter({ visible: true }), back = page.locator('.start header button.icon').first();
  await modes.or(back).first().waitFor();
  if (!await modes.count()) await back.click();
  await modes.waitFor();
};
const mode = (nth: number): Open => async (page, noted) => { await toModes(page, noted); await click(page, '.start .modes > button', nth); };
const settings = (tab: number): Open => async (page) => {
  await toModes(page);
  await click(page, '.start header button.text:not(.back)');
  await click(page, '.settings[role=dialog] [role=tab]', tab);
};
const setup: Open = async (page) => { await settings(1)(page); await click(page, '.settings .main .card button.ctl'); await page.locator('.cs').waitFor(); };
const flight = (nth: number, then?: (page: Page) => Promise<unknown>): Open => async (page, noted) => {
  await mode(nth)(page, noted);
  await page.locator('.start .bar button.fly').last().click();
  await page.locator('.start').waitFor({ state: 'detached' });
  await page.locator('.race-loading').waitFor({ state: 'detached' });
  await page.waitForTimeout(800);
  await then?.(page);
};
const lessonOver = async (page: Page) => {
  const result = page.locator('.backdrop[role=dialog]'), skip = page.locator('.training-hud .actions button').last();
  for (let i = 0; i < 60 && !await result.count(); i++) {
    await skip.click({ timeout: 4000 }).catch(() => { /* gone meanwhile: the step passed by itself */ });
    await page.waitForTimeout(150);
  }
  await result.waitFor();
};
const racer: Profile['flight'] = { aircraft: 'racer', mode: 'freeflight', map: 'marshfield' };
/** noted: with the strip along the bottom. asked: about usage reports. noPad: no d-pad there: in flight the controller flies, and its Start opens the menu, or it is one that the game does not know. */
interface Screen { name: string; open: Open; profile?: Partial<Profile>; noted?: true; asked?: true; unknown?: true; noPad?: true }
const SCREENS: Screen[] = [
  { name: 'welcome', profile: { showWelcome: true }, open: (page) => page.locator('.welcome.held').waitFor() },
  { name: 'menu, flight modes', open: toModes },
  { name: 'menu, training', open: mode(0) },
  { name: 'menu, free flight', open: mode(1) },
  { name: 'menu, race', open: mode(2) },
  { name: 'menu, mission', open: mode(3) },
  { name: 'menu, maps', open: async (page) => { await mode(1)(page); await click(page, '.start .thumb button'); } },
  { name: 'menu, where to start', open: async (page) => { await mode(1)(page); await click(page, '.start .start-place'); } },
  { name: 'aircraft setup', open: async (page) => { await mode(1)(page); await click(page, '.start .configure'); await page.locator('.setup[role=dialog]').waitFor(); } },
  { name: 'aircraft setup, quad', profile: { flight: racer }, open: async (page) => { await mode(1)(page); await click(page, '.start .configure'); await page.locator('.setup[role=dialog]').waitFor(); } },
  ...['general', 'controls', 'graphics', 'flight display', 'account'].map((tab, i): Screen => ({ name: `settings, ${tab}`, open: settings(i) })),
  { name: 'controller setup', open: setup },
  { name: 'controller setup, its second tab', open: async (page) => { await setup(page); await click(page, '.cs [role=tab]', 1); } },
  { name: 'guided calibration', open: async (page) => { await setup(page); await click(page, '.cs header button.accent'); await page.locator('.gc').waitFor(); } },
  { name: 'layout editor', open: async (page) => { await settings(3)(page); await click(page, '.settings .main button.ctl:not(.seg *)', -1); await page.locator('.osd.editing').waitFor(); } },
  { name: 'bug report', open: async (page) => { await toModes(page); await page.keyboard.press('F9'); await page.locator('.bug .dlg').waitFor(); } },
  { name: 'flight', open: flight(1), noPad: true },
  { name: 'flight, quad', profile: { flight: racer }, open: flight(1), noPad: true },
  { name: 'flight, a lesson', open: flight(0), noPad: true },
  { name: 'flight, a race', open: flight(2), noPad: true },
  { name: 'flight, a mission', open: flight(3), noPad: true },
  { name: 'flight, paused', open: flight(1, async (page) => { await page.keyboard.press('Escape'); await page.locator('.start').waitFor(); }) },
  { name: 'controls card', open: flight(1, async (page) => { await page.locator('.controls-help').evaluate((el: HTMLElement) => { el.click(); }); await page.locator('#controls-card-title').waitFor(); }) },
  { name: 'a lesson\'s result', open: flight(0, lessonOver) },
  { name: 'new controller, over the menu', noted: true, open: mode(1) },
  { name: 'new controller, in flight', noted: true, open: flight(1), noPad: true },
  { name: 'unknown controller, over the menu', noted: true, unknown: true, open: mode(1), noPad: true },
  { name: 'usage question, over the menu', noted: true, asked: true, open: async (page) => { await page.locator(`${STRIP} [role=status]`).waitFor(); await mode(1)(page, true); } },
];

const found: Faults = {}, said = new Map<string, string>(), looked = new Set<string>(), broken: string[] = [];
const pictures = args.pictures && join(process.cwd(), args.pictures);
if (pictures) mkdirSync(pictures, { recursive: true });

async function look(lang: string, { touch, sizes }: (typeof DEVICES)[number], screen: Screen) {
  const started = Date.now();
  // Each in a browser of its own, as it were: what the last one kept would be there too.
  const context = await browser.newContext({ locale: lang === 'es' ? 'es-ES' : 'en-US', userAgent: WINDOWS, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  await context.addInitScript(pretend, !screen.unknown);
  await context.addInitScript(holdStrip, !!screen.asked);
  await context.addInitScript(auditTools);
  await context.addInitScript(holdWelcome);
  const page = await context.newPage();
  page.setDefaultTimeout(SLOW);
  const profile = defaultProfile();
  await page.addInitScript((text) => { localStorage.setItem('f-light.profile', text); }, JSON.stringify({
    ...profile, updatedAt: 1, showWelcome: false, language: lang, graphics: withPreset(profile.graphics, 'low', false), flight: { aircraft: 'cadet', mode: 'freeflight', map: 'marshfield' }, ...screen.profile,
  }));
  await withoutWorld(page, server.url);
  try {
    await page.setViewportSize(sizes[0]);
    await page.goto(server.url);
    await screen.open(page, screen.noted);
    const listed = (at: string, kind: string) => (one: { where: string }) => !!known[nameOf(screen.name, kind, one.where)]?.includes(at);
    const note = (at: string, kind: string, one: { where: string; what?: string }) => {
      const name = nameOf(screen.name, kind, one.where);
      if (!found[name]?.includes(at)) (found[name] ??= []).push(at);
      said.set(`${name} ${at}`, one.what ?? '');
    };
    // First what is seen, at each size; then the keys, which move the focus and what scrolls.
    for (const size of [...sizes].reverse()) {
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
      const at = `${lang} ${sizeName(size)}`, faults = await twice(() => settled(page), ({ kind, id }) => `${kind} ${id}`, (f) => listed(at, f.kind)(f));
      for (const f of faults) note(at, f.kind, f);
      if (pictures) {
        if (args.marks) await page.evaluate((ids) => { (globalThis as unknown as Pretend).__audit.mark(ids); }, faults.map((f) => f.id));
        await page.screenshot({ path: join(pictures, `${screen.name.replace(/\W+/g, '-')}-${lang}-${sizeName(size)}.jpg`), type: 'jpeg', quality: 75 });
        if (args.marks) await page.evaluate(() => { (globalThis as unknown as Pretend).__audit.mark([]); });
      }
    }
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.waitForTimeout(200);
      const at = `${lang} ${sizeName(size)}`;
      for (const c of await twice(() => unreachedByTab(page), ({ id }) => id, listed(at, 'not by Tab'))) note(at, 'not by Tab', c);
      if (!screen.noPad) for (const c of await twice(() => unreachedByPad(page), ({ id }) => id, listed(at, 'not by the d-pad'))) note(at, 'not by the d-pad', c);
      looked.add(`${screen.name} ${at}`);
    }
  } catch (err) {
    broken.push(`${screen.name}, ${lang} ${sizes.map(sizeName).join(' and ')}: ${String(err).split('\n').slice(0, 12).join(' ')}`);
  } finally {
    await context.close();
    console.log(`${lang} ${sizes.map(sizeName).join(' and ').padEnd(19)} ${screen.name.padEnd(34)} ${Math.round((Date.now() - started) / 1000)} s`);
  }
}

const screens = SCREENS.filter((s) => !positionals.length || positionals.some((words) => s.name.includes(words)));
if (!screens.length) throw new Error(`Nothing is called ${positionals.join(', ')}`);
const server = await devServer(), browser = await launch(!!process.env.CI);
const todo = screens.flatMap((screen) => LANGUAGES.flatMap((lang) => DEVICES.map((device) => () => look(lang, device, screen))));
await todo.shift()!(); // alone: a server just started prepares each file when first asked
// GitHub's computers have four cores, and draw with them.
await Promise.all(Array.from({ length: process.env.CI ? 3 : 4 }, async () => { for (let next = todo.shift(); next; next = todo.shift()) await next(); }));
await browser.close();
await server.close();

const wasLooked = (fault: string, at: string) => looked.has(`${fault.split(': ')[0]} ${at}`);
if (args.update) {
  writeFileSync(LIST, `${JSON.stringify(updated(known, found, wasLooked), null, 1).replace(/\[\n\s+/g, '[').replace(/",\n\s{2}"/g, '", "').replace(/"\n\s+\]/g, '"]')}\n`);
  console.log(`${LIST} is put right`);
}
const { fresh, gone } = compare(known, found, wasLooked);
for (const { fault, at } of fresh) console.log(`NEW  ${fault} (${at}) ${said.get(`${fault} ${at}`)}`);
for (const { fault, at } of gone) console.log(`GONE ${fault} (${at})`);
if (gone.length) console.log(`${process.env.GITHUB_ACTIONS ? '::warning::' : ''}${gone.length} faults listed in apps/web/e2e/layoutFaults.json are gone: take them off it (--update), or they can come back unseen`);
for (const text of broken) console.log(`FAIL ${text}`);
console.log(`\n${looked.size} screens looked at; faults: ${Object.values(found).flat().length}, new: ${fresh.length}`);
process.exit((fresh.length && !args.update) || broken.length ? 1 : 0);
