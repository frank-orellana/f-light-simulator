// Plays everything the game has with a pretend Xbox controller: each aircraft in free flight, each
// mission, race and lesson (skipped step by step to its end), with the views, the controller's
// buttons, a reset, a pause and back. Fails on a page error, a console warning, a screen with no way
// on, or a value shown as NaN or undefined. Also changes every setting and sets a controller up
// (screens.ts). It says nothing about how it looks or feels.
//   pnpm playthrough                    all of it, about a minute and a half
//   pnpm playthrough lesson             the runs whose name has this: free, mission, race, lesson,
//                                       screen (settings, controller setup, a flight that fails or waits, a flight recorded, a bug reported),
//                                       tool (the track builder, the model editor and the Geodata tool), an id
// Options: --browser firefox (the screens only: it draws the flights in software, too slowly);
//   --part 2/3 (the second of three parts, for as many machines: parts.ts).
// On CI a run whose page lost a file of the game is played once more; right the second time, it passes with a warning (playAgain).
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { firefox, type ConsoleMessage, type Page } from 'playwright';
import { AIRCRAFT, isFlyable } from '@f-light/core/aircraft';
import { MISSIONS, missionAircraft } from '@f-light/core/mission/missions';
import { defaultProfile, type Profile } from '@f-light/core/profile';
import { raceAircraft, TRACKS } from '@f-light/core/race/tracks';
import { withPreset } from '@f-light/core/settings';
import { defaultTutorialAircraft, defaultTutorialMap, isTutorialPlayable, TUTORIALS } from '@f-light/core/tutorials';
import { help } from '../../../scripts/help.ts';
import { devServer, launch, root, withoutWorld } from './game.ts';
import { geodata, geodataApi, geodataServer } from './geodata.ts';
import { partOf } from './parts.ts';
import { controlsCard, lostContext, lostContextVr, dPad, FAILS_AS, failedFlight, bugReport, menuAgainFlat, menuAgainVr, vrQuestionLate, vrQuestionStarting, flightRecording, goggles, starts, modelEditor, secondThumb, settings, silentServer, guided, powerInputs, setup, trackBuilder } from './screens.ts';

help(import.meta.url);
const TRIAL = JSON.parse(process.env.TRIAL ?? '{}') as { graphics?: object; size?: { width: number; height: number }; noPack?: boolean; only?: string[]; openings?: number };
const spent = new Map<string, { ms: number; n: number }>();
/** Trial: how long each line of the screens waits. */
function timeLines(proto: Record<string, unknown>) {
  for (const name of ['click', 'waitFor', 'count', 'isVisible', 'evaluate', 'waitForTimeout', 'goto', 'reload', 'innerText', 'waitForFunction', 'press', 'all', 'scrollIntoViewIfNeeded', 'setViewportSize', 'getAttribute', 'boundingBox', 'waitForEvent', 'selectOption', 'fill']) {
    const real = proto[name];
    if (typeof real !== 'function') continue;
    proto[name] = async function (this: unknown, ...args: unknown[]) {
      const at = /e2e\/((?:screens|playthrough|geodata)\.ts:\d+)/.exec((new Error().stack ?? '').split('\n').slice(2, 3).join(''))?.[1];
      const from = Date.now();
      try { return await (real as (...a: unknown[]) => unknown).apply(this, args); } finally {
        if (at) { const key = `${at} ${name}`, had = spent.get(key) ?? { ms: 0, n: 0 }; had.ms += Date.now() - from; had.n++; spent.set(key, had); }
      }
    };
  }
}
const { positionals, values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'), allowPositionals: true,
  options: { browser: { type: 'string', default: 'chromium' }, part: { type: 'string' } },
});
if (!['chromium', 'firefox'].includes(args.browser)) throw new Error(`Not a browser this knows: ${args.browser}`);

/** Side by side: more, and a computer draws each too slowly to play. GitHub draws with its processor. */
const PAGES = process.env.CI ? 2 : 5;
/** Known controllers are listed by system: GitHub's Linux would have none for this one. */
const WINDOWS = args.browser === 'firefox' ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0'
  : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
/** Longest a run may take: a page that froze answers nothing, and would keep the rest waiting for good. */
const LONGEST = process.env.CI ? 600_000 : 150_000;
/** More steps than any lesson has: skipping that never ends is a fault. */
const MOST_STEPS = 40;
interface Run { name: string; kind: 'free' | 'mission' | 'race' | 'lesson' | 'screen' | 'tool'; menu: RegExp; flight: Profile['flight'] }
const SCREENS = { 'screen lost context': lostContext, 'screen lost context in VR': lostContextVr, 'screen menu again': menuAgainFlat, 'screen menu again in VR': menuAgainVr, 'screen VR question': vrQuestionStarting, 'screen VR question too late': vrQuestionLate, 'screen settings': settings, 'screen controller setup': setup, 'screen guided calibration': guided, 'screen power inputs': powerInputs, 'screen d-pad': dPad, 'screen second thumb': secondThumb, 'screen controls card': controlsCard, 'screen failed flight': failedFlight, 'screen silent server': silentServer, 'screen flight recording': flightRecording, 'screen bug report': bugReport, 'screen goggles': goggles, 'screen starts': starts };
/** The tools' pages: whose server, where, and what is done there. */
const TOOLS = {
  'tool track builder': { of: 'builder', at: '', play: trackBuilder },
  'tool model editor': { of: 'builder', at: '?model', play: modelEditor },
  'tool geodata': { of: 'geodata', at: '', play: geodata },
} as const;
const toolOf = (run: Run) => TOOLS[run.name as keyof typeof TOOLS];
const parked: Profile['flight'] = { aircraft: 'cadet', mode: 'freeflight', map: 'marshfield' };
const all: Run[] = [
  ...Object.keys(SCREENS).map((name): Run => ({ name, kind: 'screen', menu: /Free flight/, flight: parked })),
  ...Object.keys(TOOLS).map((name): Run => ({ name, kind: 'tool', menu: /./, flight: parked })),
  ...AIRCRAFT.filter(isFlyable).map((a): Run => ({ name: `free ${a.id}`, kind: 'free', menu: /Free flight/, flight: { aircraft: a.id, mode: 'freeflight', map: 'marshfield' } })),
  ...MISSIONS.map((m): Run => ({ name: `mission ${m.id}`, kind: 'mission', menu: /mission/i, flight: { aircraft: missionAircraft(m)[0]?.id ?? 'cadet', mode: 'mission', map: m.map, track: m.id } })),
  ...TRACKS.map((r): Run => ({ name: `race ${r.id}`, kind: 'race', menu: /against the clock/, flight: { aircraft: raceAircraft(r)[0]?.id ?? 'racer', mode: 'race', map: r.map, track: r.id } })),
  ...TUTORIALS.filter(isTutorialPlayable).map((l): Run => ({ name: `lesson ${l.id}`, kind: 'lesson', menu: /Guided lessons/, flight: { aircraft: defaultTutorialAircraft(l) ?? 'cadet', mode: 'training', map: defaultTutorialMap(l), tutorial: l.id, assist: l.assist } })),
].filter((r) => (args.browser === 'chromium' || (r.kind === 'screen' && r.name !== 'screen second thumb')) // its touches are Chromium's to send
  && (!positionals.length || positionals.some((words) => r.name.includes(words))));
if (!all.length) throw new Error(`Nothing is called ${positionals.join(', ')}`);
if (TRIAL.only) all.splice(0, all.length, ...all.filter((r) => TRIAL.only!.includes(r.name)));
const runs = args.part === undefined ? all : partOf(all, args.part);

interface Pretend { __axes: number[]; __down: number[]; __trigger: number; __pad: { id: string; mapping: GamepadMappingType; buttons: number } }
/** In the page, before its scripts: one controller (__pad), moved by __axes, __down and __trigger (the right one, part way too). */
function pretend() {
  Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); // automation: the game would ignore controllers
  const page = globalThis as unknown as Pretend;
  page.__axes = [0, 0, 0, 0];
  page.__down = [];
  page.__trigger = 0;
  page.__pad = { id: 'xinput', mapping: 'standard', buttons: 17 };
  navigator.sendBeacon = () => true; // its telemetry is no player's: not sent (a beacon passes page.route)
  const send = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (what, how) => (String(what).endsWith('/v1/events') ? Promise.resolve(new Response()) : send(what, how));
  navigator.getGamepads = () => [{
    id: page.__pad.id, index: 0, mapping: page.__pad.mapping, connected: true, timestamp: performance.now(), axes: [...page.__axes],
    buttons: Array.from({ length: page.__pad.buttons }, (_, i) => ({ pressed: page.__down.includes(i), touched: false, value: page.__down.includes(i) ? 1 : i === 7 ? page.__trigger : 0 })),
  }] as unknown as Gamepad[];
}
/**
 * In the page, before its scripts: what it warns of is put in words there and then. Firefox gives no more of an object
 * than "JSHandle@object", and one asked for later is lost when the page closes meanwhile.
 */
function logInWords() {
  for (const level of ['error', 'warn'] as const) {
    const log = console[level].bind(console);
    console[level] = (...parts: unknown[]) => {
      log(...parts.map((part) => {
        if (part instanceof Error) return `${part} ${part.stack}`;
        if (typeof part !== 'object' || !part) return part;
        try {
          return JSON.stringify(part, (_, value: unknown) => (value instanceof Error ? `${value} ${value.stack}` : value));
        } catch {
          return `${part} (not to be put in words)`;
        }
      }));
    };
  }
}
const hold = (page: Page, axes: number[], down: number[] = []) => page.evaluate(([a, d]) => {
  Object.assign(globalThis, { __axes: a, __down: d });
}, [axes, down] as const);
const words = (page: Page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 220));

/** What went wrong, and in which runs. */
const problems = new Map<string, Set<string>>();
const note = (run: Run, text: string) => problems.set(text, (problems.get(text) ?? new Set()).add(run.name));

const FULL_THROTTLE = [0, -1, 0, 0];
async function fly(page: Page) {
  await hold(page, FULL_THROTTLE);
  await page.waitForTimeout(1800);
  await hold(page, [0.3, -1, 0.2, 0.3]);
  await page.waitForTimeout(1500);
  for (let view = 0; view < 3; view++) {
    await page.keyboard.press('KeyV');
    await page.waitForTimeout(250);
  }
  // Every button but the triggers and the d-pad; Start twice, to the menu and back.
  for (const button of [0, 1, 2, 3, 4, 5, 10, 11, 9, 9]) {
    await hold(page, FULL_THROTTLE, [button]);
    await page.waitForTimeout(110);
    await hold(page, FULL_THROTTLE);
    await page.waitForTimeout(110);
  }
  if (await page.locator('button.fly').count()) await page.keyboard.press('Escape'); // B opened the menu too
  await page.waitForTimeout(200);
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(500);
}
async function skipThrough(page: Page, run: Run) {
  const skip = page.locator('button').filter({ hasText: /^Skip/, visible: true }).first();
  let steps = 0;
  for (; steps < MOST_STEPS && await skip.count(); steps++) {
    await skip.click({ timeout: 3000 }).catch(() => { /* gone meanwhile: the step passed by itself */ });
    await page.waitForTimeout(180);
  }
  if (!steps) note(run, `no step to skip: ${await words(page)}`);
  if (steps === MOST_STEPS) note(run, `skipping never ends: ${await words(page)}`);
}

const server = await devServer();
const uses = (of: 'builder' | 'geodata') => runs.some((r) => r.kind === 'tool' && toolOf(r).of === of);
const tools = {
  builder: uses('builder') ? await devServer(join(root, '../tools/race-track-builder')) : undefined,
  geodata: uses('geodata') ? await geodataServer() : undefined,
};
const browser = args.browser === 'firefox' ? await firefox.launch({ headless: !process.env.CI })
  : await launch(!!process.env.CI); // GitHub has no GPU, and without one Firefox has WebGL only in a window
async function limited(run: Run) {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<void>((done) => {
    timer = setTimeout(() => {
      note(run, `still not done after ${LONGEST / 1000} s: a page that froze?`);
      console.log(`FAIL ${run.name}`);
      done();
    }, LONGEST);
  });
  await Promise.race([play(run), late]);
  clearTimeout(timer);
}
async function play(run: Run) {
  const started = Date.now();
  const page = await browser.newPage({ viewport: TRIAL.size ?? { width: 900, height: 560 }, locale: 'en-US', ...(process.env.CI && { userAgent: WINDOWS }) });
  if (!spent.size) { spent.set('-', { ms: 0, n: 0 }); timeLines(Object.getPrototypeOf(page)); timeLines(Object.getPrototypeOf(page.locator('a'))); timeLines(Object.getPrototypeOf(page.keyboard)); }
  await page.addInitScript(() => {
    const t = { frames: 0, from: 0 };
    const each = () => { t.from ||= performance.now(); t.frames++; requestAnimationFrame(each); };
    requestAnimationFrame(each);
    Object.assign(globalThis, { __fps: () => `${t.frames} frames in ${Math.round((performance.now() - t.from) / 1000)} s` });
  });
  if (TRIAL.noPack) await page.addInitScript(() => {
    const real = WebGL2RenderingContext.prototype.getExtension as (this: WebGL2RenderingContext, name: string) => unknown;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) { return /bptc|astc/.test(name) ? null : real.call(this, name); } as typeof WebGL2RenderingContext.prototype.getExtension;
  });
  page.setDefaultTimeout(process.env.CI ? 60_000 : 25_000);
  // From the moment the page goes to another address (a reload too) until the new one is in, all it says is the old
  // page's: Firefox reports each file the move stops as failed to load, and the game, still running, a shader that
  // could not be built. Not the game's: a player who reloads sees none of it. A few such reports can still come just
  // after the new page is in, so a screen reloads only to test a reload (silentServer.before).
  let leaving = false;
  page.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) leaving = true; });
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) leaving = false; });
  /** The emulated headset, whose session outlives the GPU there, asks the lost context for its colours. */
  const emulatorLost = (text: string) => run.name === 'screen lost context in VR' && text.includes('iwer.js');
  page.on('pageerror', (err) => { if (!leaving && !emulatorLost(err.stack ?? '')) note(run, `page error: ${(err.stack ?? err.message).split('\n').slice(0, 3).join(' | ')}`); });
  const said = (m: ConsoleMessage) => {
    const text = m.text().includes('JSHandle@') ? `${m.text()} (an object nobody could read: perhaps harmless)` : m.text();
    if (run.name === 'screen failed flight' && text.includes(FAILS_AS)) return;
    if (run.name.startsWith('screen lost context') && /webgl_context_lost|CONTEXT_LOST_WEBGL|WebGL context (lost|successfully restored)/.test(text)) return; // told, as in the wild
    if (emulatorLost(text)) return;
    if (/^screen .* in VR$/.test(run.name) && text.includes('matching motion controller')) return; // the remotes' models are on the internet
    // The world's tiles are left out (withoutWorld), the graphics driver has its own remarks, and only one page at a time may fill the screen.
    if (['error', 'warning'].includes(m.type()) && !/404|Failed to load resource|GPU stall|GL Driver|JavaScript Warning: "(WebGL|WEBGL|Request for fullscreen was denied|.*bounce tracker)/.test(text)) note(run, `${m.type()}: ${text.slice(0, 260)}`);
  };
  page.on('console', (m) => { if (!leaving) said(m); });
  if (args.browser === 'firefox') await page.addInitScript(logInWords);
  await page.addInitScript(pretend);
  await page.addInitScript((text) => { if (!localStorage.getItem('f-light.profile')) localStorage.setItem('f-light.profile', text); },
    JSON.stringify({ ...defaultProfile(), updatedAt: 1, showWelcome: false, flight: run.flight, graphics: run.name.startsWith('screen lost context') || run.kind === 'tool' ? defaultProfile().graphics : { ...withPreset(defaultProfile().graphics, 'low', false), renderScale: 0.5 } }));
  await withoutWorld(page, run.kind === 'tool' ? tools[toolOf(run).of]!.url : server.url);
  if (run.kind === 'tool' && toolOf(run).of === 'geodata') await geodataApi(page, tools.geodata!.url);
  if (process.env.LEAK) await page.route('**/render/preview.ts*', async (route) => {
    const answer = await route.fetch(), body = await answer.text();
    if (!body.includes('engine.dispose();')) throw new Error('trial: nothing to break');
    await route.fulfill({ response: answer, body: body.replace('engine.dispose();', process.env.LEAK === 'all' ? '' : 'if ((globalThis.__shut = (globalThis.__shut ?? 0) + 1) % 5) engine.dispose();') });
  });
  try {
    if (run.kind === 'tool') {
      const { of, at, play } = toolOf(run);
      // It writes this repository's files: nothing it sends gets there.
      await page.route('**/builder-api/**', (route) => (route.request().method() === 'GET' ? route.fallback() : route.abort()));
      await page.goto(tools[of]!.url + at);
      const cdp = args.browser === 'chromium' && process.env.PROF ? await page.context().newCDPSession(page) : undefined;
      await cdp?.send('Profiler.enable'); await cdp?.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp?.send('Profiler.start');
      await play(page, (text) => note(run, text));
      if (cdp) {
        const { profile } = await cdp.send('Profiler.stop'), nodes = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map<number, number>();
        for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
        const self = new Map<string, number>(), whole = new Map<string, number>();
        profile.samples!.forEach((id, i) => {
          const ms = profile.timeDeltas![i] / 1000, name = (n: number) => { const c = nodes.get(n)!.callFrame; return `${c.functionName || '(anon)'} ${c.url.split('/').at(-1)!.split('?')[0]}:${c.lineNumber + 1}`; };
          self.set(name(id), (self.get(name(id)) ?? 0) + ms);
          const seen = new Set<string>();
          for (let n: number | undefined = id; n !== undefined; n = parent.get(n)) { const k = name(n); if (!seen.has(k)) { seen.add(k); whole.set(k, (whole.get(k) ?? 0) + ms); } }
        });
        for (const [title, map] of [['self', self], ['whole', whole]] as const) for (const [k, ms] of [...map].sort((a, b) => b[1] - a[1]).slice(0, title === 'self' ? 25 : 60)) console.log(`prof ${title} ${(ms / 1000).toFixed(1)} s ${k}`);
      }
      return;
    }
    // What a screen sets up before the game opens (silentServer.before), so as not to reload it for that.
    const screen = run.kind === 'screen' ? SCREENS[run.name as keyof typeof SCREENS] as { before?: (page: Page) => Promise<void>; at?: string } : undefined;
    await screen?.before?.(page);
    await page.goto(server.url + (screen?.at ?? ''));
    const start = page.locator('button.fly').first();
    await page.locator('button.fly, button').filter({ visible: true }).first().waitFor();
    await page.waitForTimeout(800);
    if (run.kind === 'screen') {
      await SCREENS[run.name as keyof typeof SCREENS](page, (text) => note(run, text));
      return;
    }
    // The menu opens on the flight's own page or on the first one; on a busy computer its start button comes after the buttons round it.
    const menu = page.locator('button').filter({ hasText: run.menu, visible: true }).first();
    await start.filter({ visible: true }).or(menu).first().waitFor();
    if (!await start.isVisible()) await menu.click();
    await start.click();
    await page.locator('button.fly').waitFor({ state: 'detached' });
    await page.locator('.race-loading').waitFor({ state: 'detached' });
    await page.waitForTimeout(700);
    if (run.kind === 'lesson') await skipThrough(page, run);
    else await fly(page);
    const broken = await page.evaluate(() => /\bNaN\b|\bundefined\b|\[object|Infinity/.exec(document.body.innerText)?.[0]);
    if (broken) note(run, `shows "${broken}": ${await words(page)}`);
    await page.keyboard.press('Escape');
    // A lesson skipped to its end is over: nothing to resume, only the menu's next flight.
    const back = page.locator('button').filter({ hasText: /Resume|Back to/, visible: true });
    await (run.kind === 'lesson' ? back.or(page.locator('button.fly').filter({ visible: true })) : back).first().waitFor({ timeout: 3000 })
      .catch(async () => note(run, `paused with no way back: ${await words(page)}`));
  } catch (err) {
    // Where: under an open screen the page's words are the menu's.
    const at = /(?:screens|geodata|playthrough)\.ts:\d+/.exec((err as Error).stack ?? '')?.[0];
    note(run, `stuck${at ? ` at ${at}` : ''}: ${String(err).split('\n')[0]}: ${await words(page).catch(() => 'the page is gone')}`);
  } finally {
    console.log(`fps  ${run.name}: ${await Promise.race([page.evaluate(() => (globalThis as unknown as { __fps: () => string }).__fps()).catch(() => '?'), new Promise((d) => { setTimeout(d, 5000, 'frozen'); })])}`);
    await page.close();
    console.log(`${[...problems.values()].some((names) => names.has(run.name)) ? 'FAIL' : 'ok  '} ${run.name.padEnd(28)} ${Math.round((Date.now() - started) / 1000)} s`);
  }
}

// A server just started prepares each file when first asked: one page alone gets them all ready. Five at once, on a
// busy computer, all waited longer than a page may take.
if (runs.some((r) => r.kind !== 'tool')) {
  const first = await browser.newPage();
  await first.goto(server.url, { timeout: 120_000 }).finally(() => first.close());
}
/**
 * On CI, a run whose page could not load a file is played once more, alone on a fresh page: GitHub's shared
 * computers now and then lose a module (Firefox, Babylon's shaders from the dev server). Wrong twice fails, with
 * both tries' problems; right the second time passes, and the first try's problems are still printed, as
 * warnings. Anything else that goes wrong fails at once: a control read late may be the game's own fault, and
 * players would meet it too.
 */
const LOST_FILE = /Loading failed for the module|(loading|fetch) dynamically imported module|Importing a module script failed|Unable to compile effect/i;
const flaky = new Map<string, Set<string>>();
const failedOnce = (r: Run) => [...problems.values()].some((names) => names.has(r.name));
async function playAgain() {
  const of = (r: Run) => [...problems].filter(([, names]) => names.has(r.name)).map(([text]) => text);
  // A page that froze is not played again: that takes too long, and is rarely luck.
  const again = runs.filter((r) => of(r).some((text) => LOST_FILE.test(text)) && !of(r).some((text) => text.startsWith('still not done')));
  const first = new Map<string, string[]>();
  for (const r of again) {
    first.set(r.name, of(r));
    for (const [text, names] of problems) if (names.delete(r.name) && !names.size) problems.delete(text);
  }
  for (const r of again) {
    console.log(`again ${r.name}`);
    await limited(r);
    const into = failedOnce(r) ? problems : flaky;
    for (const text of first.get(r.name)!) into.set(text, (into.get(text) ?? new Set()).add(r.name));
  }
}
const queue = [...runs];
try {
  await Promise.all(Array.from({ length: PAGES }, async () => {
    for (let run = queue.shift(); run; run = queue.shift()) await limited(run);
  }));
  if (process.env.CI) await playAgain();
} finally {
  await Promise.race([browser.close(), new Promise((done) => { setTimeout(done, 10_000); })]); // one with a frozen page may not close
  await Promise.all([server.close(), tools.builder?.close(), tools.geodata?.close()]);
}
for (const [text, where] of problems) console.log(`FAIL ${[...where].join(', ')}\n     ${text}`);
// On GitHub as a warning on the run's page too; % and line ends would end the annotation.
const annotation = (text: string) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
for (const [text, where] of flaky) {
  console.log(`${process.env.GITHUB_ACTIONS ? '::warning::' : ''}${annotation(`right the second time: ${[...where].join(', ')}: ${text}`)}`);
}
for (const [key, { ms, n }] of [...spent].sort((a, b) => b[1].ms - a[1].ms).slice(0, 40)) console.log(`line ${(ms / 1000).toFixed(1).padStart(6)} s ${String(n).padStart(4)} x ${key}`);
console.log(problems.size ? `\n${problems.size} problems in ${runs.length} runs` : `Played ${runs.length} runs, nothing wrong`);
process.exit(problems.size ? 1 : 0);
