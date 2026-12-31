// The first screen of the test site's landing page, from the game: the pilot's own view of the parked plane, with the
// radio's sticks and the plane's ailerons, elevator and rudder moving one after another (apps/landing/README.md).
//   node apps/web/e2e/landingHero.ts
// Options: --map, --aircraft, --preset, --season, --out FOLDER (the frames only: the page's pictures stay as they are).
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
    map: { type: 'string', default: 'ktvl' }, aircraft: { type: 'string', default: 'cadet' }, preset: { type: 'string', default: 'high' },
    season: { type: 'string', default: 'summer' }, out: { type: 'string' },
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
  page.__axes = [0, 0, 0, 0];
  navigator.getGamepads = () => [{
    id: 'xinput', index: 0, mapping: 'standard', connected: true, timestamp: performance.now(), axes: [...page.__axes],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
  }] as unknown as Gamepad[];
}

const folder = args.out ? resolve(args.out) : TAKE, { poses, frames } = plan();
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const server = await devServer(), browser = await launch();
try {
  // 2560 x 1440 pixels, with the radio as large as on a screen of 1600 x 900.
  const size = { width: 1600, height: 900 }, tab = await browser.newPage({ locale: 'en-US', viewport: size, deviceScaleFactor: 1.6 });
  await tab.addInitScript(pretend);
  const { page, call } = await openGame(browser, server.url, { aircraft: args.aircraft, preset: args.preset, season: args.season, map: args.map, size, world: true }, tab);
  await page.addStyleTag({ content: '#app > :not(canvas) { visibility: hidden !important }' });
  await call('show', { view: 'ground' });
  /** The controls take a moment to get there, as servos do. */
  const take = async (name: string, [roll, pitch, yaw]: Sticks) => {
    await page.evaluate((axes) => { Object.assign(globalThis, { __axes: axes }); }, [yaw, 0, roll, pitch]);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(folder, `${name}.png`) });
  };
  await take('rest-000', REST);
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
if (!args.out) await makeHero();
process.exit();
