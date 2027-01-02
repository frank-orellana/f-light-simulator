// pnpm bench --cross: a long flight away from the map, over ground, photos, trees, houses and streets that stream in as
// it goes, which the other scenes leave out. Made-up tiles (madeTiles.ts), from a server of its own here, so every
// computer measures the same. Says how many frames took long, and what the game asks for while the camera stands still,
// which should be nothing. It uses what every build has of dev/bench.ts, so --against can measure older commits too.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import type { Plugin } from 'vite';
import { openGame, root } from './game.ts';
import { madeTile } from './madeTiles.ts';
import { line } from './table.ts';

/** From Marshfield over its edge and on, m: most of it beyond the map's own ground. Faster than any aircraft here, so that much streams in. */
const FROM: [number, number] = [0, 1000], TO: [number, number] = [2500, 13_000], UP = 160, SPEED = 200;
/** How long it stands still, before and after: a tile whose server did not answer is asked for again after 15 s. */
const STILL_MS = 20_000;
/** As a near server: one that answers at once would hide what waits. */
const ANSWERS_MS = 30;
const PATH = '/places-dev/';

/** The made-up world in a build's server, in place of the places server's; each tile asked for, in order, goes into asked. */
export function madeWorld(asked: string[]): Plugin {
  return {
    name: 'bench-made-world', enforce: 'pre',
    configurePreviewServer: (server) => {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0];
        if (!path?.startsWith(PATH)) return next();
        const file = path.slice(PATH.length), tile = file.startsWith('tiles/') ? file.slice(6) : undefined;
        if (tile) asked.push(tile);
        const answer = async () => {
          // Its list of places is the game's own: no newer map than the one in the build.
          const made = tile ? await madeTile(tile) : file === 'index.json' ? { type: 'application/json', body: await readFile(join(root, 'public/places/index.json')) } : undefined;
          await new Promise((done) => { setTimeout(done, ANSWERS_MS); });
          if (!made) { res.statusCode = 404; res.end(); return; }
          res.setHeader('content-type', made.type);
          res.end(made.body);
        };
        answer().catch(next);
      });
    },
  };
}

interface Frame { at: number; ms: number }
export interface CrossTimes {
  seconds: number; frames: number; usual: number; longest: number;
  /** Frames over so many ms; and the script's tasks, which say more where a computer draws slowly. */
  over50: number; over100: number; tasks50: number; tasks100: number; longestTask: number;
  /** Tiles asked for before it left, on the way, and standing still before and after. */
  before: number; flying: number; still: string[];
  /** Of those on the way, how many of each layer. */
  layers: Record<string, number>;
  /** The longest tasks: how far along, km, and ms. */
  worst: { km: number; ms: number }[];
}

interface BenchPage { __bench: { scene(): import('@babylonjs/core/scene').Scene } }
/** In the page: moves the camera by the clock, not by the frame, so that a slow computer has as much to load in a second. */
async function flyAcross([from, to, up, speed]: readonly [[number, number], [number, number], number, number]) {
  const camera = (globalThis as unknown as BenchPage).__bench.scene().getCameraByName('previewCam') as import('@babylonjs/core/Cameras/arcRotateCamera').ArcRotateCamera;
  const dx = to[0] - from[0], dz = to[1] - from[1], metres = Math.hypot(dx, dz), frames: Frame[] = [], tasks: Frame[] = [];
  const watch = new PerformanceObserver((list) => { for (const e of list.getEntries()) tasks.push({ at: e.startTime, ms: e.duration }); });
  watch.observe({ type: 'longtask' });
  // None told is good news only where one would be: a browser that tells of none is found out with one of our own.
  // From a timer: what the test itself calls in the page does not count as a task of the page's.
  setTimeout(() => { for (const from = performance.now(); performance.now() - from < 80;) { /* busy */ } });
  await new Promise((done) => { setTimeout(done, 500); });
  if (!tasks.length) throw new Error('This browser tells of no long tasks');
  tasks.length = 0;
  const start = performance.now();
  let last = start;
  for (let s = 0; s < 1;) {
    const now = await new Promise(requestAnimationFrame);
    frames.push({ at: now - start, ms: now - last });
    last = now;
    s = Math.min(1, (now - start) / 1000 * speed / metres);
    const eye = camera.position.clone().set(from[0] + dx * s, up, from[1] + dz * s);
    camera.setTarget(eye.clone().addInPlaceFromFloats(dx / metres * 4 * up, -up, dz / metres * 4 * up));
    camera.setPosition(eye);
  }
  await new Promise((done) => { setTimeout(done, 100); }); // the last tasks are told later
  watch.disconnect();
  return { frames: frames.slice(1), tasks: tasks.map(({ at, ms }) => ({ at: at - start, ms })).filter(({ at }) => at >= 0) };
}

export async function measureCross(browser: Browser, url: string, asked: string[], { preset, throttle, size }: {
  preset: string; throttle: number; size: { width: number; height: number };
}, picture?: string): Promise<CrossTimes> {
  asked.length = 0;
  const { page, call } = await openGame(browser, url, { preset, aircraft: 'tourer', season: 'summer', size, map: 'marshfield', world: true });
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    const metres = Math.hypot(TO[0] - FROM[0], TO[1] - FROM[1]), ahead = [(TO[0] - FROM[0]) / metres, (TO[1] - FROM[1]) / metres];
    /** At the start or the end of the way, looking along it, until all is there. */
    const at = ([x, z]: [number, number]) => call('show', { eye: [x, UP, z], look: [x + ahead[0] * 4 * UP, 0, z + ahead[1] * 4 * UP] });
    const still: string[] = [];
    const stand = async () => { const from = asked.length; await page.waitForTimeout(STILL_MS); still.push(...asked.slice(from)); };
    await at(FROM);
    const before = asked.length;
    await stand();
    const left = asked.length, { frames, tasks } = await page.evaluate(flyAcross, [FROM, TO, UP, SPEED] as const);
    await at(TO);
    const flying = asked.length - left, layers: Record<string, number> = {};
    for (const tile of asked.slice(left)) { const layer = tile.split('/')[0]; layers[layer] = (layers[layer] ?? 0) + 1; }
    if (picture) await page.screenshot({ path: picture });
    await stand();
    const ms = frames.map((f) => f.ms).sort((a, b) => a - b), over = (list: readonly Frame[], limit: number) => list.filter((f) => f.ms > limit + 1).length; // three of a 60 Hz screen's frames are 50 ms, or a hair more
    const worst = [...tasks].sort((a, b) => b.ms - a.ms).slice(0, 5);
    return {
      seconds: metres / SPEED, frames: frames.length, usual: ms[ms.length >> 1] ?? 0, longest: ms.at(-1) ?? 0,
      over50: over(frames, 50), over100: over(frames, 100), tasks50: tasks.length, tasks100: over(tasks, 100), longestTask: worst[0]?.ms ?? 0,
      before, flying, still, layers, worst: worst.map(({ at: when, ms: took }) => ({ km: when / 1e6 * SPEED, ms: took })),
    };
  } finally {
    await page.close();
  }
}

/** Shows the runs, each beside its name; true when something was asked for while the camera stood still. */
export function showCross(runs: [string, CrossTimes][]): boolean {
  console.log(line(['', 'frames', 'usual ms', 'over 50', 'over 100', 'longest', 'held 50', 'held 100', 'held most', 'at first', 'on the way', 'still']));
  for (const [name, r] of runs) {
    console.log(line([name, r.frames, r.usual.toFixed(1), r.over50, r.over100, Math.round(r.longest), r.tasks50, r.tasks100, Math.round(r.longestTask), r.before, r.flying, r.still.length]));
  }
  console.log('Frames, ms; held: the script\'s own tasks, ms; tiles asked for.');
  for (const [name, { worst, still, layers }] of runs) {
    console.log(`${name}: asked for on the way: ${Object.entries(layers).map(([layer, n]) => `${n} ${layer}`).join(', ')}`);
    if (worst.length) console.log(`${name}: the longest tasks: ${worst.map(({ km, ms }) => `${Math.round(ms)} ms after ${km.toFixed(1)} km`).join(', ')}`);
    if (still.length) console.log(`${name}: ASKED FOR WHILE STANDING STILL: ${still.slice(0, 20).join(', ')}${still.length > 20 ? ` and ${still.length - 20} more` : ''}`);
  }
  return runs.some(([, r]) => r.still.length > 0);
}
