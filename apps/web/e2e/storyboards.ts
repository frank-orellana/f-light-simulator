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
/** The keys a step asks for, held while its picture is taken. */
const HELD: Record<string, string[]> = {
  'power-apply': ['KeyW'], 'yaw-right': ['KeyD'], 'yaw-left': ['KeyA'], 'pitch-up': ['ArrowDown'], 'pitch-down': ['ArrowUp'],
  'bank-right': ['ArrowRight'], 'bank-left': ['ArrowLeft'], turn: ['ArrowRight'], 'turn-left': ['ArrowLeft'], 'rc-power': ['KeyW'], 'rc-lift': ['KeyW', 'ArrowDown'], 'rc-rings': ['ArrowRight'],
  'cockpit-power': ['KeyW'], 'cockpit-lift': ['KeyW', 'ArrowDown'],
  'lift-apply': ['KeyW'], 'tilt-forward': ['ArrowUp'], 'tilt-back': ['ArrowDown'], 'slide-right': ['ArrowRight'], 'slide-left': ['ArrowLeft'],
  'pilot-lift': ['KeyW'], 'set-down': ['KeyS'],
  'roll-ahead': ['KeyW'], steer: ['KeyD'], 'roll-out': ['KeyW'], liftoff: ['ArrowDown'], 'climb-gates': ['ArrowDown'],
  'turn-away': ['ArrowLeft'], 'turn-height': ['ArrowLeft', 'ArrowDown'], 'fly-back': ['ArrowLeft'], flare: ['ArrowDown'],
};

/** The still steps (an airplane's surfaces, a helicopter's rotor disc): the keys that move the part all the way, both ways. */
const BOTH_WAYS: Record<string, [string, string]> = {
  'yaw-show': ['KeyD', 'KeyA'], 'pitch-show': ['ArrowDown', 'ArrowUp'], 'roll-show': ['ArrowRight', 'ArrowLeft'],
};

/** Presses the button with these words, if it is there. */
const press = (page: Page, words: string) => page.evaluate((text) => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().includes(text));
  button?.click();
  return !!button;
}, words);

/** The same, once it is there: a cold or busy computer takes its time to show a page. */
async function choose(page: Page, words: string) {
  for (const end = Date.now() + 15_000; !(await press(page, words)); await page.waitForTimeout(200)) {
    if (Date.now() > end) throw new Error(`No button called ${words}`);
  }
  await page.waitForTimeout(400);
}

/** The game's start menu, past the first visit's questions. */
async function openMenu({ page, url }: Stage, vr: boolean) {
  page.setDefaultTimeout(LOAD_MS);
  await withoutWorld(page, url);
  // The remotes' models come from the WebXR input profiles' site, as in a headset.
  if (vr) await page.route('https://immersive-web.github.io/**', (route) => route.continue());
  await page.goto(`${url}${vr ? '?xr=1' : ''}`);
  await choose(page, 'Continue');
  if (await press(page, 'Later')) await page.waitForTimeout(400);
}

/** Into the emulated headset, from the question as the flight begins. guide: outside "How to fly", the first time its guide opens, which a click closes. */
async function enterVr(stage: Stage, guide: boolean) {
  const { page, keep } = stage;
  await keep(page, 'choice', 'In VR or in the window: asked as the flight begins');
  await page.click('.immersive');
  await page.waitForTimeout(3500); // the session, and the remotes' models
  if (!guide) return;
  await keep(page, 'guide', 'The remotes\' guide, the first time in VR');
  const { width, height } = page.viewportSize()!;
  await page.mouse.click(width / 2, height / 2);
  await page.waitForTimeout(SETTLE);
}

const stepNow = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('.training-hud')?.dataset.step ?? '');

/**
 * A lesson from its first step to its result: a picture of each step, then Skip. placed: each step is
 * tried again before its picture, which puts the aircraft where the step begins, not where Skip left it.
 */
async function playLesson(stage: Stage, lesson: string, vr: boolean, track?: string, placed = false) {
  const { page, keep } = stage;
  await openMenu(stage, vr);
  await choose(page, 'Training');
  if (track) await choose(page, track);
  await choose(page, lesson);
  const chip = { kestrel: 'Kestrel' }[stage.aircraft];
  if (chip) await choose(page, chip);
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
    if (placed) {
      await page.evaluate(() => document.querySelector<HTMLElement>('.training-hud .actions button')?.click());
      await page.waitForTimeout(SETTLE);
    }
    const keys = HELD[step] ?? [];
    for (const key of keys) await page.keyboard.down(key);
    if (keys.length) await page.waitForTimeout(350); // the part moves; shorter than the step needs
    await keep(page, step, (await words()).trim());
    for (const key of keys) await page.keyboard.up(key);
    if (vr && step === 'yaw-show') {
      await page.waitForTimeout(5500);
      await keep(page, `${step}-help`, 'Not done for 5 s: the card with the remotes in front');
    }
    const heli = !!track?.endsWith('helicopters'); // its pedals show no part
    if (BOTH_WAYS[step] && (!track || track === 'Real planes' || (heli && step !== 'yaw-show'))) {
      const [one, other] = BOTH_WAYS[step];
      await page.keyboard.down(one);
      await page.waitForTimeout(1500);
      await keep(page, `${step}-one-way`, (await words()).trim());
      await page.keyboard.up(one);
      await page.keyboard.down(other);
      await page.waitForTimeout(1500); // so the line that says so is up
      await keep(page, `${step}-other-way`, (await words()).trim());
      await page.keyboard.up(other);
    }
    // Skipped, unless it has gone on by itself meanwhile.
    await page.evaluate((from) => {
      const hud = document.querySelector<HTMLElement>('.training-hud');
      if (hud?.dataset.step === from) hud.querySelectorAll<HTMLElement>('.actions button')[2]?.click();
    }, step);
    await page.waitForFunction((from) => document.querySelector<HTMLElement>('.training-hud')?.dataset.step !== from, step);
    await page.waitForTimeout(SETTLE);
  }
  await page.waitForTimeout(1000); // the lesson's last second, darkening (core END_SECONDS)
  await keep(page, 'result', 'The result');
}

async function vrMenus(stage: Stage) {
  const { page, keep } = stage;
  await openMenu(stage, true);
  await press(page, 'Free flight');
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector<HTMLElement>('button.fly')?.click());
  await page.waitForSelector('.immersive');
  await page.waitForTimeout(SETTLE);
  await enterVr(stage, true);
  await keep(page, 'flight', 'Free flight, the readouts low on the right');
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(500);
  await keep(page, 'grip', 'The grip held: a laser to aim at a board');
  await page.mouse.up({ button: 'right' });
  // The head turned 90 degrees to the right, in two drags; then down to the hands.
  const { width, height } = page.viewportSize()!, x = width / 2, y = height / 2;
  const drag = async (dx: number, dy: number, button: 'left' | 'right' = 'left', from = { x, y }) => {
    await page.mouse.move(from.x, from.y);
    await page.waitForTimeout(100);
    await page.mouse.down({ button });
    await page.waitForTimeout(150);
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 12 });
    await page.waitForTimeout(150);
  };
  for (const turn of [-196, -197]) { await drag(turn, 0); await page.mouse.up(); }
  await drag(0, -120);
  await page.mouse.up();
  await page.waitForTimeout(2000);
  await keep(page, 'radio', 'Turned right 90 degrees, looking down: the radio came along');
  await drag(0, 120);
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLE);
  await page.mouse.move(x, y);
  await page.waitForTimeout(300);
  await keep(page, 'paused', 'The pause menu, a remote on it: its edge lit, it can be carried');
  await drag(220, 60, 'right');
  await page.evaluate(([cx, cy]) => {
    // The trigger pulled with the grip still held: it chooses nothing.
    const at = { clientX: cx, clientY: cy, button: 0, bubbles: true, pointerId: 1 };
    for (const type of ['pointerdown', 'pointerup']) document.elementFromPoint(cx, cy)?.dispatchEvent(new PointerEvent(type, at));
  }, [x + 220, y + 60]);
  await page.waitForTimeout(400);
  await keep(page, 'carried', 'The menu carried with the grip; the trigger pulled meanwhile chooses nothing');
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(300);
  await keep(page, 'let-go', 'Let go: it stays, and is pointed at as before');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLE);
  await keep(page, 'again', 'Opened again: where it was put, from where the player faces');
  await page.mouse.move(width * 0.63, height * 0.626);
  await page.waitForTimeout(300);
  await page.mouse.click(width * 0.63, height * 0.626);
  await page.waitForTimeout(SETTLE);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLE);
  await keep(page, 'put-back', 'Put boards back chosen: the menu in front again, at the next pause');
}

/** The radio in the Ground view: held low, its sticks following the keys, and carried with the grip. */
async function vrRadio(stage: Stage) {
  const { page, keep } = stage;
  await openMenu(stage, true);
  await press(page, 'Free flight');
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector<HTMLElement>('button.fly')?.click());
  await page.waitForSelector('.immersive');
  await page.waitForTimeout(SETTLE);
  await enterVr(stage, true);
  await keep(page, 'ahead', 'Looking ahead: the radio low in the view');
  const { width, height } = page.viewportSize()!, x = width / 2, y = height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 170, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await keep(page, 'centred', 'Looking down at it: the sticks at rest, the throttle low');
  for (const [key, name, words] of [
    ['KeyW', 'left-up', 'The left stick up (throttle)'], ['ArrowRight', 'right-right', 'The right stick to the right (roll)'],
    ['ArrowUp', 'right-up', 'The right stick up (nose down)'], ['KeyA', 'left-left', 'The left stick to the left (rudder)'],
  ] as const) {
    await page.keyboard.down(key);
    await page.waitForTimeout(700);
    await keep(page, name, words);
    await page.keyboard.up(key);
    await page.waitForTimeout(300);
  }
  await page.mouse.move(x, y);
  await page.waitForTimeout(300);
  await keep(page, 'pointed', 'A remote on it: its edge lit');
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(200);
  await page.mouse.move(x + 160, y - 90, { steps: 12 });
  await page.waitForTimeout(400);
  await keep(page, 'carried', 'Carried with the grip, up and to the right');
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(300);
  await page.mouse.move(x - 300, y - 200);
  await page.waitForTimeout(300);
  await keep(page, 'let-go', 'Let go: it stays there');
}

/** The lessons after "How to fly" of the other tracks: board, track, lesson. */
const LESSON_BOARDS: [name: string, track: string, lesson: string][] = [
  ['real-taxi', 'Real planes', 'Cockpit & taxi'], ['real-takeoff', 'Real planes', 'Takeoff & climb'],
  ['real-pattern', 'Real planes', 'Traffic pattern'], ['real-landing', 'Real planes', 'Approach, flaps & landing'],
  ['rc-heli-hover', 'RC helicopters', 'Tail-in hover'], ['rc-heli-sides', 'RC helicopters', 'Side-in & nose-in hover'],
  ['rc-heli-forward', 'RC helicopters', 'Forward flight & circuits'], ['rc-heli-landing', 'RC helicopters', 'Precision landing'],
  ['real-heli-hover', 'Real helicopters', 'Hover & pedals'], ['real-heli-transition', 'Real helicopters', 'Takeoff & transition'],
  ['real-heli-approach', 'Real helicopters', 'Approach & touchdown'],
  ['drone-hover', 'FPV drones', 'Throttle & hover'], ['drone-forward', 'FPV drones', 'Forward flight & turns'],
  ['drone-acro', 'FPV drones', 'Acro basics'], ['drone-landing', 'FPV drones', 'Controlled landing'],
];

export const STORYBOARDS: Record<string, Storyboard> = {
  'how-to-fly': { title: 'How to fly, on a screen', play: (stage) => playLesson(stage, 'How to fly', false) },
  'how-to-fly-vr': { title: 'How to fly, in VR', play: (stage) => playLesson(stage, 'How to fly', true) },
  ...Object.fromEntries([['real-plane', 'Real planes'], ['rc-heli', 'RC helicopters'], ['real-heli', 'Real helicopters'], ['drone', 'FPV drones']]
    .flatMap(([name, track]) => [false, true].map((vr): [string, Storyboard] => [
      `how-to-fly-${name}${vr ? '-vr' : ''}`,
      { title: `How to fly, ${track.toLowerCase()}, ${vr ? 'in VR' : 'on a screen'}`, play: (stage) => playLesson(stage, 'How to fly', vr, track) },
    ]))),
  ...Object.fromEntries([['rc-taxi', 'Taxi'], ['rc-takeoff', 'Takeoff & climb'], ['rc-turns', 'Level turns & orientation'], ['rc-landing', 'Approach & landing']]
    .map(([name, lesson]): [string, Storyboard] => [name, { title: `RC planes, ${lesson.toLowerCase()}`, play: (stage) => playLesson(stage, lesson, false, 'RC planes') }])),
  ...Object.fromEntries(LESSON_BOARDS.map(([name, track, lesson]): [string, Storyboard] => [
    name, { title: `${track}, ${lesson.toLowerCase()}`, play: (stage) => playLesson(stage, lesson, false, track, true) },
  ])),
  'vr-radio': { title: 'VR: the radio in the Ground view', play: vrRadio },
  'vr-menus': { title: 'VR: guide, boards and pause', play: vrMenus },
};
