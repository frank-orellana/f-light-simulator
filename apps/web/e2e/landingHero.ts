// The first screen of the test site's landing page, from the game: the pilot's own view of the parked plane, with the
// radio's sticks and the plane's ailerons, elevator and rudder moving one after another (apps/landing/README.md).
//   node apps/web/e2e/landingHero.ts
// Options: --map, --pilot X,Z (where the pilot stands, m on the map; the plane is where a flight begins), --aircraft, --preset,
// --season, --radio UP,TURNS (how far the radio is moved up, in px, and how many turns of the mouse wheel smaller), --out FOLDER
// (the frames only: the page's pictures stay as they are), --still (only the picture at rest, to choose the rest with).
// A pretend controller holds each pose of the loop while its picture is taken, so the game draws the sticks and the plane
// from the same input, and nothing depends on how fast it draws. Then apps/landing/hero.ts makes the page's files.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { makeHero, TAKE, type Take } from '../../landing/hero.ts';
import { help } from '../../../scripts/help.ts';
import { devServer, knownSeason, launch, openGame } from './game.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    map: { type: 'string', default: 'ktvl' }, pilot: { type: 'string', default: '269.2,1156.3' }, aircraft: { type: 'string', default: 'cadet' }, preset: { type: 'string', default: 'high' },
    season: { type: 'string', default: 'summer' }, radio: { type: 'string', default: '115,3' }, out: { type: 'string' }, still: { type: 'boolean' },
  },
});
knownSeason(args.season);

/** Right, back and right are positive: roll, pitch and yaw as the sticks move in mode 2. */
type Sticks = [roll: number, pitch: number, yaw: number];
const FPS = 24, FAR = 0.9, REST: Sticks = [0, 0, 0];
/** The loop: seconds to get to each place, slowly at both ends. The same place again is a pause. */
const oneAxis = (axis: number): [number, Sticks][] => {
  const to = (by: number) => REST.map((_, i) => (i === axis ? by : 0)) as Sticks;
  return [[0.6, to(FAR)], [0.2, to(FAR)], [1, to(-FAR)], [0.2, to(-FAR)], [0.65, REST], [0.4, REST]];
};
const LOOP: [number, Sticks][] = [
  [0.4, REST], ...oneAxis(0), ...oneAxis(1), ...oneAxis(2),
  // A turn to the right, as a pilot would fly it, and back.
  [0.6, [0.5, 0.35, 0.4]], [0.2, [0.5, 0.35, 0.4]], [0.7, REST], [0.2, REST],
];

/** Every pose of the loop once, and the pose at each moment. */
function plan(): { poses: Sticks[]; frames: number[] } {
  const poses: Sticks[] = [], frames: number[] = [], known = new Map([[REST.join(), -1]]);
  const seconds = LOOP.reduce((sum, [time]) => sum + time, 0);
  for (let frame = 0; frame < Math.round(seconds * FPS); frame++) {
    let left = frame / FPS, from = REST, i = 0;
    while (left > LOOP[i]![0]) {
      left -= LOOP[i]![0];
      from = LOOP[i++]![1];
    }
    const [time, to] = LOOP[i]!, t = left / time, eased = t * t * (3 - 2 * t);
    // To the nearest twentieth, so that the way back uses the pictures of the way there.
    const sticks = from.map((a, k) => (Math.round((a + (to[k]! - a) * eased) * 20) || 0) / 20) as Sticks, key = sticks.join();
    if (!known.has(key)) known.set(key, poses.push(sticks) - 1);
    frames.push(known.get(key)!);
  }
  return { poses, frames };
}

/** In the page, before its scripts: one ordinary gamepad, held where __axes says. */
function pretend() {
  Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); // automation: the game would ignore controllers
  const page = globalThis as unknown as { __axes: number[] };
  page.__axes = [0, 1, 0, 0]; // the throttle stick towards the pilot: the plane stands still
  navigator.getGamepads = () => [{
    id: 'xinput', index: 0, mapping: 'standard', connected: true, timestamp: performance.now(), axes: [...page.__axes],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
  }] as unknown as Gamepad[];
}

const folder = args.out ? resolve(args.out) : args.still ? `${TAKE}-still` : TAKE, { poses, frames } = plan();
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const server = await devServer(), browser = await launch();
try {
  // 2560 x 1440 pixels, with the radio as large as on a screen of 1280 x 720.
  const size = { width: 1280, height: 720 }, tab = await browser.newPage({ locale: 'en-US', viewport: size, deviceScaleFactor: 2 });
  await tab.addInitScript(pretend);
  const spot = { debug: '1', pilot: args.pilot }; // platform/debug.ts
  const { page, call } = await openGame(browser, server.url, { aircraft: args.aircraft, preset: args.preset, season: args.season, map: args.map, size, world: true, ...spot }, tab);
  await call('show', { view: 'ground' });
  // The radio higher and smaller than usual, as a player moves and sizes it, so that the whole of its sticks shows, on a wide
  // window too.
  const [up = 0, smaller = 0] = args.radio.split(',').map(Number);
  const radio = await page.locator('.radio .hold.top').boundingBox();
  if (!radio) throw new Error('The ground view shows no radio');
  const x = radio.x + radio.width / 2, y = radio.y + 20;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - up, { steps: 5 });
  await page.mouse.up();
  for (let turn = 0; turn < smaller; turn++) await page.mouse.wheel(0, 100);
  await page.addStyleTag({ content: '#app > :not(canvas) { visibility: hidden !important } body > :not(#app) { display: none !important }' });
  /** The controls take a moment to get there, as servos do. */
  const take = async (name: string, [roll, pitch, yaw]: Sticks) => {
    await page.evaluate((axes) => { Object.assign(globalThis, { __axes: axes }); }, [yaw, 1, roll, pitch]);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(folder, `${name}.png`) });
  };
  await take('rest-000', REST);
  if (args.still) poses.length = 0;
  for (const [n, sticks] of poses.entries()) {
    await take(`pose-${n}`, sticks);
    // At rest again now and then: what differs between these moves by itself.
    if (n % 10 === 9 || n === poses.length - 1) await take(`rest-${String(n + 1).padStart(3, '0')}`, REST);
    if (n % 20 === 19) console.log(`${n + 1} of ${poses.length} poses`);
  }
  writeFileSync(join(folder, 'take.json'), JSON.stringify({ fps: FPS, frames, poses: poses.length } satisfies Take));
  console.log(`${poses.length} poses, a loop of ${(frames.length / FPS).toFixed(1)} s, in ${folder}`);
} finally {
  await browser.close();
  await server.close();
}
if (!args.out && !args.still) await makeHero();
process.exit();
