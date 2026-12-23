// Plays everything the game has with a pretend Xbox controller: each aircraft in free flight, each
// mission, race and lesson (skipped step by step to its end), with the views, the controller's
// buttons, a reset, a pause and back. Fails on a page error, a console warning, a screen with no way
// on, or a value shown as NaN or undefined. It says nothing about how it looks or feels.
//   pnpm playthrough                    all of it, about a minute and a half
//   pnpm playthrough lesson             the runs whose name has this: free, mission, race, lesson, an id
import { parseArgs } from 'node:util';
import type { Page } from 'playwright';
import { AIRCRAFT, isFlyable } from '@f-light/core/aircraft';
import { MISSIONS, missionAircraft } from '@f-light/core/mission/missions';
import { defaultProfile, type Profile } from '@f-light/core/profile';
import { raceAircraft, TRACKS } from '@f-light/core/race/tracks';
import { defaultTutorialAircraft, defaultTutorialMap, isTutorialPlayable, TUTORIALS } from '@f-light/core/tutorials';
import { help } from '../../../scripts/help.ts';
import { devServer, launch, withoutWorld } from './game.ts';

help(import.meta.url);
const { positionals } = parseArgs({ args: process.argv.slice(2).filter((arg) => arg !== '--'), allowPositionals: true, options: {} });

/** Side by side: more, and a computer draws each too slowly to play. */
const PAGES = 5;
/** More steps than any lesson has: skipping that never ends is a fault. */
const MOST_STEPS = 40;
interface Run { name: string; kind: 'free' | 'mission' | 'race' | 'lesson'; menu: RegExp; flight: Profile['flight'] }
const runs: Run[] = [
  ...AIRCRAFT.filter(isFlyable).map((a): Run => ({ name: `free ${a.id}`, kind: 'free', menu: /Free flight/, flight: { aircraft: a.id, mode: 'freeflight', map: 'marshfield' } })),
  ...MISSIONS.map((m): Run => ({ name: `mission ${m.id}`, kind: 'mission', menu: /mission/i, flight: { aircraft: missionAircraft(m)[0]?.id ?? 'cadet', mode: 'mission', map: m.map, track: m.id } })),
  ...TRACKS.map((r): Run => ({ name: `race ${r.id}`, kind: 'race', menu: /against the clock/, flight: { aircraft: raceAircraft(r)[0]?.id ?? 'racer', mode: 'race', map: r.map, track: r.id } })),
  ...TUTORIALS.filter(isTutorialPlayable).map((l): Run => ({ name: `lesson ${l.id}`, kind: 'lesson', menu: /Guided lessons/, flight: { aircraft: defaultTutorialAircraft(l) ?? 'cadet', mode: 'training', map: defaultTutorialMap(l), tutorial: l.id, assist: l.assist } })),
].filter((r) => !positionals.length || positionals.some((words) => r.name.includes(words)));
if (!runs.length) throw new Error(`Nothing is called ${positionals.join(', ')}`);

interface Pretend { __axes: number[]; __down: number[] }
/** In the page, before its scripts: one controller, moved by __axes and __down. */
function pretend() {
  Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); // automation: the game would ignore controllers
  const page = globalThis as unknown as Pretend;
  page.__axes = [0, 0, 0, 0];
  page.__down = [];
  navigator.getGamepads = () => [{
    id: 'xinput', index: 0, mapping: 'standard', connected: true, timestamp: performance.now(), axes: [...page.__axes],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: page.__down.includes(i), touched: false, value: page.__down.includes(i) ? 1 : 0 })),
  }] as unknown as Gamepad[];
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
const browser = await launch();
async function play(run: Run) {
  const page = await browser.newPage({ viewport: { width: 900, height: 560 }, locale: 'en-US' });
  page.setDefaultTimeout(25_000);
  page.on('pageerror', (err) => note(run, `page error: ${(err.stack ?? err.message).split('\n').slice(0, 3).join(' | ')}`));
  page.on('console', (m) => {
    // The world's tiles are left out (withoutWorld), and the graphics driver has its own remarks.
    if (['error', 'warning'].includes(m.type()) && !/404|Failed to load resource|GPU stall|GL Driver/.test(m.text())) note(run, `${m.type()}: ${m.text().slice(0, 260)}`);
  });
  await page.addInitScript(pretend);
  await page.addInitScript((text) => { localStorage.setItem('f-light.profile', text); },
    JSON.stringify({ ...defaultProfile(), updatedAt: 1, showWelcome: false, flight: run.flight }));
  await withoutWorld(page, server.url);
  try {
    await page.goto(server.url);
    const start = page.locator('button.fly').first();
    await page.locator('button.fly, button').filter({ visible: true }).first().waitFor();
    await page.waitForTimeout(800);
    if (!await start.isVisible()) await page.locator('button').filter({ hasText: run.menu, visible: true }).first().click();
    await start.click();
    await page.locator('button.fly').waitFor({ state: 'detached' });
    if (run.kind === 'race') await page.locator('.race-loading').waitFor({ state: 'detached' });
    await page.waitForTimeout(700);
    if (run.kind === 'lesson') await skipThrough(page, run);
    else await fly(page);
    const broken = await page.evaluate(() => /\bNaN\b|\bundefined\b|\[object|Infinity/.exec(document.body.innerText)?.[0]);
    if (broken) note(run, `shows "${broken}": ${await words(page)}`);
    await page.keyboard.press('Escape');
    await page.locator('button').filter({ hasText: /Resume|Back to/, visible: true }).first().waitFor({ timeout: 3000 })
      .catch(async () => note(run, `paused with no way back: ${await words(page)}`));
  } catch (err) {
    note(run, `stuck: ${String(err).split('\n')[0]}: ${await words(page).catch(() => 'the page is gone')}`);
  }
  await page.close();
  console.log(`${[...problems.values()].some((names) => names.has(run.name)) ? 'FAIL' : 'ok  '} ${run.name}`);
}

const queue = [...runs];
try {
  await Promise.all(Array.from({ length: PAGES }, async () => {
    for (let run = queue.shift(); run; run = queue.shift()) await play(run);
  }));
} finally {
  await browser.close();
  await server.close();
}
for (const [text, where] of problems) console.log(`FAIL ${[...where].join(', ')}\n     ${text}`);
console.log(problems.size ? `\n${problems.size} problems in ${runs.length} runs` : `Played ${runs.length} runs, nothing wrong`);
process.exit(problems.size ? 1 : 0);
