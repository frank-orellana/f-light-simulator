// The storyboards pnpm storyboard plays (storyboard.ts): each drives the game as a player would and
// keeps a picture at each moment worth looking at. To add one, add an entry to STORYBOARDS.
import type { Page } from 'playwright';
import { withoutWorld } from './game.ts';

export interface Frame { file: string; step: string; caption: string }
export interface Stage {
  page: Page;
  url: string;
  aircraft: string;
  /** Keeps a picture of what the page shows now. */
  keep(page: Page, step: string, caption: string): Promise<void>;
}
export interface Storyboard { title: string; play(stage: Stage): Promise<void> }

/** How long the boards, the banner and the camera take to settle after a change, ms. */
const SETTLE = 1400;
const LOAD_MS = 90_000;
/** The keys a step of "How to fly" asks for, held while its picture is taken. */
const HELD: Record<string, string[]> = {
  'power-apply': ['KeyW'], 'yaw-right': ['KeyD'], 'yaw-left': ['KeyA'], 'pitch-up': ['ArrowDown'], 'pitch-down': ['ArrowUp'],
  'bank-right': ['ArrowRight'], 'bank-left': ['ArrowLeft'], turn: ['ArrowRight'], 'rc-power': ['KeyW'], 'rc-lift': ['KeyW', 'ArrowDown'], 'rc-rings': ['ArrowRight'],
  'cockpit-power': ['KeyW'], 'cockpit-lift': ['KeyW', 'ArrowDown'],
  'lift-apply': ['KeyW'], 'tilt-forward': ['ArrowUp'], 'tilt-back': ['ArrowDown'], 'slide-right': ['ArrowRight'], 'slide-left': ['ArrowLeft'],
  'pilot-lift': ['KeyW'], 'set-down': ['KeyS'],
};

/** Presses the button with these words, if it is there. */
const press = (page: Page, words: string) => page.evaluate((text) => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().includes(text));
  button?.click();
  return !!button;
}, words);

/** The game's start menu, past the first visit's questions. */
async function openMenu({ page, url }: Stage, vr: boolean) {
  page.setDefaultTimeout(LOAD_MS);
  await withoutWorld(page, url);
  // The remotes' models come from the WebXR input profiles' site, as in a headset.
  if (vr) await page.route('https://immersive-web.github.io/**', (route) => route.continue());
  await page.goto(`${url}${vr ? '?xr=1' : ''}`);
  await page.waitForSelector('button');
  for (const words of ['Continue', 'Later']) {
    if (await press(page, words)) await page.waitForTimeout(400);
  }
}

/** Into the emulated headset. guide: outside "How to fly", the first time its guide opens, which a click closes. */
async function enterVr(stage: Stage, guide: boolean) {
  const { page, keep } = stage;
  await page.click('.vr-test');
  await page.waitForTimeout(3500); // the session, and the remotes' models
  if (!guide) return;
  await keep(page, 'guide', 'The remotes\' guide, the first time in VR');
  const { width, height } = page.viewportSize()!;
  await page.mouse.click(width / 2, height / 2);
  await page.waitForTimeout(SETTLE);
}

const stepNow = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('.training-hud')?.dataset.step ?? '');

/** A lesson from its first step to its result: a picture of each step, then Skip. */
async function playLesson(stage: Stage, lesson: string, vr: boolean, track?: string) {
  const { page, keep } = stage;
  await openMenu(stage, vr);
  await press(page, 'Training');
  await page.waitForTimeout(600);
  if (track && !(await press(page, track))) throw new Error(`No track called ${track}`);
  await page.waitForTimeout(400);
  if (!(await press(page, lesson))) throw new Error(`No lesson called ${lesson}`);
  const chip = { kestrel: 'Kestrel' }[stage.aircraft];
  if (chip && !(await press(page, chip))) throw new Error(`No aircraft called ${chip} in ${lesson}`);
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector<HTMLElement>('button.fly')?.click());
  await page.waitForSelector('.training-hud');
  await page.waitForTimeout(SETTLE);
  if (vr) await enterVr(stage, false);
  // In VR the page's own words are the keyboard's: the card's name says enough.
  const words = () => page.evaluate((selector) => [...document.querySelectorAll(selector)].at(-1)?.textContent ?? '',
    vr ? '.training-hud .lesson' : '.banner, .training-hud .prompt');
  const seen = new Set<string>();
  for (let step = await stepNow(page); step; step = await stepNow(page)) {
    if (seen.has(step)) throw new Error(`Back on step ${step}`);
    seen.add(step);
    const keys = HELD[step] ?? [];
    for (const key of keys) await page.keyboard.down(key);
    if (keys.length) await page.waitForTimeout(350); // the part moves; shorter than the step needs
    await keep(page, step, (await words()).trim());
    for (const key of keys) await page.keyboard.up(key);
    // Skipped, unless it has gone on by itself meanwhile.
    await page.evaluate((from) => {
      const hud = document.querySelector<HTMLElement>('.training-hud');
      if (hud?.dataset.step === from) hud.querySelectorAll<HTMLElement>('.actions button')[2]?.click();
    }, step);
    await page.waitForFunction((from) => document.querySelector<HTMLElement>('.training-hud')?.dataset.step !== from, step);
    await page.waitForTimeout(SETTLE);
  }
  await keep(page, 'result', 'The result');
}

async function vrMenus(stage: Stage) {
  const { page, keep } = stage;
  await openMenu(stage, true);
  await press(page, 'Free flight');
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector<HTMLElement>('button.fly')?.click());
  await page.waitForSelector('.vr-test');
  await page.waitForTimeout(SETTLE);
  await enterVr(stage, true);
  await keep(page, 'flight', 'Free flight, the readouts low on the right');
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(500);
  await keep(page, 'grip', 'The grip held: a laser to aim at a board');
  await page.mouse.up({ button: 'right' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLE);
  await keep(page, 'paused', 'The pause menu');
}

export const STORYBOARDS: Record<string, Storyboard> = {
  'how-to-fly': { title: 'How to fly, on a screen', play: (stage) => playLesson(stage, 'How to fly', false) },
  'how-to-fly-vr': { title: 'How to fly, in VR', play: (stage) => playLesson(stage, 'How to fly', true) },
  ...Object.fromEntries([['real-plane', 'Real planes'], ['rc-heli', 'RC helicopters'], ['real-heli', 'Real helicopters'], ['drone', 'FPV drones']]
    .flatMap(([name, track]) => [false, true].map((vr): [string, Storyboard] => [
      `how-to-fly-${name}${vr ? '-vr' : ''}`,
      { title: `How to fly, ${track.toLowerCase()}, ${vr ? 'in VR' : 'on a screen'}`, play: (stage) => playLesson(stage, 'How to fly', vr, track) },
    ]))),
  'vr-menus': { title: 'VR: guide, boards and pause', play: vrMenus },
};
