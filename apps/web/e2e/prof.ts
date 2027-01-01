// Where a frame goes, when pnpm bench says it costs more: for one scene of the benchmark
// (pnpm prof ground), the functions that take the script's time and that make garbage, the
// textures by size, and the meshes drawn and looked through.
// --capture saves frame data and raw profiles where every copy of the repo finds them (perfStore.ts);
// --note says what was tried; --list lists them. --android SERIAL captures over USB.
// --filter name,file limits printed rows to matching substrings. Moving scenes use the whole path.
// --submissions saves per-material WebGL call counts and a separate fence pass instead of CPU sampling.
// --schedule FRAME traces five seconds of Android scheduling on flight. --half uses an 800x450 diagnostic viewport.
// --loading profiles the script from opening the page until nothing more is being built, instead of a scene.
// --map ID: another map with the world around it, such as kbos for the Boston scenes.
// Options: --preset, --aircraft, --season, --seconds 6, --top 25.
import { parseArgs } from 'node:util';
import { chromium, type CDPSession, type Page } from 'playwright';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BenchResult } from '../src/dev/bench.ts';
import { summarize, traceFlight } from './schedule.ts';
import { submissions } from './submissions.ts';
import { help } from '../../../scripts/help.ts';
import { currentVersion } from '../version.ts';
import { knownSeason, devServer, launch, openGame, phoneView } from './game.ts';
import { captures, describeVersion, newCapture } from './perfStore.ts';

help(import.meta.url);

const { values: args, positionals: [scene = 'chase'] } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    list: { type: 'boolean' }, note: { type: 'string' }, half: { type: 'boolean' }, loading: { type: 'boolean' }, schedule: { type: 'string' },
    submissions: { type: 'boolean' }, capture: { type: 'boolean' }, android: { type: 'string' }, filter: { type: 'string' },
    preset: { type: 'string', default: 'high' }, aircraft: { type: 'string', default: 'tourer' },
    season: { type: 'string', default: 'summer' }, map: { type: 'string' }, seconds: { type: 'string', default: '6' }, top: { type: 'string', default: '25' },
  },
});
if (args.list) {
  for (const { folder, version, from, what } of captures()) {
    const { sha, dirty, age } = describeVersion(version);
    const when = new Date(Number(/(\d{13})[^\\/]*$/.exec(folder!)?.[1] ?? 0)).toISOString().slice(0, 16).replace('T', ' ');
    console.log(`${when}  ${folder}\n    ${version ? `${sha}${dirty ? '*' : ''} (${age}), ` : ''}${what ?? 'no details kept'}${from ? `, from ${from.copy}` : ''}${from?.note ? `: ${from.note}` : ''}`);
  }
  process.exit();
}
knownSeason(args.season);
if (args.note) process.env.FLIGHT_PERF_NOTE = args.note;
if (args.half && (!args.android || args.schedule === undefined)) throw new Error('--half requires --android and --schedule');
if (args.schedule !== undefined) {
  const start = Number(args.schedule);
  if (!args.android || scene !== 'flight' || args.submissions || !Number.isInteger(start) || start < 1 || start >= 700) {
    throw new Error('Use prof flight --android SERIAL --schedule FRAME, leaving several seconds before the route ends.');
  }
}
const game = { preset: args.preset, aircraft: args.aircraft, season: args.season, ...(args.map ? { map: args.map, world: true } : {}) };
const top = Number(args.top), ms = Number(args.seconds) * 1000;

const filters = (args.filter ?? '').toLowerCase().split(',');
const capture = args.capture || args.android || args.submissions;
const folder = capture ? newCapture(args.android ? 'android' : 'desktop', currentVersion(),
  `${scene}, ${args.preset}, ${args.aircraft}${args.map ? `, ${args.map}` : ''}${args.android ? `, on ${args.android}` : ''}`) : '';
function save(file: string, data: unknown) {
  if (!capture) return;
  writeFileSync(join(folder, file), JSON.stringify(data));
}

interface Call { functionName: string; url: string; lineNumber: number }
const nameOf = ({ functionName, url, lineNumber }: Call) => {
  const file = url.replace(/\?.*/, '').replace(/^.*\/(node_modules\/|packages\/|src\/)/, '');
  return `${functionName || '(anonymous)'}${file ? `  ${file}:${lineNumber + 1}` : ''}`;
};

/** Lists the functions by their own share, and by their share with what they call. */
function show(title: string, unit: string, per: number, own: Map<string, number>, withCalls: Map<string, number>) {
  if (!per) throw new Error('No frames recorded. Check the foreground tab and screen lock.');
  const rank = (map: Map<string, number>) => [...map].map(([name, value]) => ({
    name, perFrame: value / per,
  })).sort((a, b) => b.perFrame - a.perFrame);
  const self = rank(own), inclusive = rank(withCalls);
  save(title + '.json', { frames: per, unit, self, inclusive });
  const each = args.loading ? `${unit} in all` : `${unit} a frame`;
  const list = (rows: typeof self) => rows.filter(({ name }) => filters.some((part) => name.toLowerCase().includes(part))).slice(0, top)
    .map(({ name, perFrame }) => `  ${perFrame.toFixed(2).padStart(8)}  ${name}`).join('\n');
  console.log(`\n## ${title}: in the function itself, ${each}\n${list(self)}`);
  console.log(`\n## ${title}: with what it calls, ${each}\n${list(inclusive)}`);
}
const add = (to: Map<string, number>, name: string, value: number) => to.set(name, (to.get(name) ?? 0) + value);

/** Walks a call tree: each function's own value, and once per path what is under it. */
function total<N>(node: N, call: (n: N) => Call, value: (n: N) => number, children: (n: N) => N[]) {
  const own = new Map<string, number>(), withCalls = new Map<string, number>();
  const walk = (n: N, path: string[]): number => {
    const name = nameOf(call(n)), mine = value(n);
    if (mine) add(own, name, mine);
    const sum = children(n).reduce((s, child) => s + walk(child, [...path, name]), mine);
    if (!path.includes(name)) add(withCalls, name, sum);
    return sum;
  };
  walk(node, []);
  return { own, withCalls };
}

/** Waits until no mesh has been added for a while, saying how it goes; ms since the page was opened. */
async function built(page: Page) {
  const QUIET = 6000, LONGEST = 300_000;
  let last = -1, since = 0;
  for (;;) {
    const { meshes, now } = await page.evaluate<{ meshes: number; now: number }>('({ meshes: __bench.scene().meshes.length, now: performance.now() })');
    if (meshes !== last) { last = meshes; since = now; }
    if (now - since > QUIET || now > LONGEST) return { meshes, ms: Math.round(since), whole: now - since > QUIET };
    await page.waitForTimeout(500);
  }
}

async function cpu(cdp: CDPSession, wait: () => Promise<number>) {
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  const frames = await wait();
  const { profile } = await cdp.send('Profiler.stop');
  save('cpu.cpuprofile', profile);
  const time = new Map<number, number>();
  profile.samples?.forEach((id, i) => time.set(id, (time.get(id) ?? 0) + (profile.timeDeltas?.[i] ?? 0) / 1000));
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const { own, withCalls } = total(profile.nodes[0], (n) => n.callFrame, (n) => (/^\((idle|program|root)\)$/.test(n.callFrame.functionName) ? 0 : time.get(n.id) ?? 0),
    (n) => (n.children ?? []).map((id) => nodes.get(id)!));
  show('Script', 'ms', frames, own, withCalls);
}

async function garbage(cdp: CDPSession, wait: () => Promise<number>) {
  await cdp.send('HeapProfiler.enable');
  const t0 = performance.now();
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  const frames = await wait();
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  save('allocations.heapprofile', profile);
  console.log('FRAMES', frames, 'in', performance.now() - t0, 'ms');
  const ways = new Map<string, number>();
  const go = (n: typeof profile.head, path: string[]) => { const here = [nameOf(n.callFrame), ...path].slice(0, 7); if (n.selfSize) add(ways, here.join(' < '), n.selfSize / 1024); for (const c of n.children) go(c, here); };
  go(profile.head, []);
  console.log('## WAYS\n' + [...ways].sort((a, b) => b[1] - a[1]).slice(0, 110).map(([w, v]) => (v / frames).toFixed(2) + ' ' + w.replace(/@babylonjs\/core/g, 'B')).join('\n'));
  const { own, withCalls } = total(profile.head, (n) => n.callFrame, (n) => n.selfSize / 1024, (n) => n.children);
  show('Garbage', 'KB', frames, own, withCalls);
}

const server = await devServer();
const adb = (...cmd: string[]) => execFileSync('adb', ['-s', args.android!, ...cmd], { encoding: 'utf8' }).trim();
const port = 'tcp:' + new URL(server.url).port;
let forward: string | undefined, reversed = false, tab: Page | undefined;
async function connect() {
  if (!args.android) return launch();
  forward = adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote');
  adb('reverse', '--no-rebind', port, port);
  reversed = true;
  return chromium.connectOverCDP('http://127.0.0.1:' + forward, { timeout: 15000 });
}
let browser: Awaited<ReturnType<typeof connect>> | undefined;
async function profile() {
  browser = await connect();
  if (args.android) {
    // Android Chrome exposes its existing context. Only navigate and close our own tab.
    tab = await browser.contexts()[0].newPage();
    await tab.bringToFront();
    await phoneView(tab, {
      width: args.half ? 800 : 1600, height: args.half ? 450 : 900, deviceScaleFactor: 1, mobile: false,
    });
  }
  if (args.loading) {
    const page = tab ?? await browser.newPage({ locale: 'en-US', viewport: { width: 1600, height: 900 } });
    await cpu(await page.context().newCDPSession(page), async () => {
      await openGame(browser!, server.url, game, page);
      const ready = Math.round(await page.evaluate<number>('performance.now()')), end = await built(page);
      save('loading.json', { options: { ...args, android: !!args.android }, ready, ...end });
      console.log(`# Loading, ${args.preset}: the game up after ${ready} ms, ${end.whole ? 'all built' : 'NOT all built'} after ${end.ms} ms, ${end.meshes} meshes`);
      return 1; // the totals, not a frame's share
    });
    return;
  }
  const { page, names, call } = await openGame(browser, server.url, game, tab);
  if (!names.includes(scene)) throw new Error(`No scene ${scene}; there are ${names.join(', ')}`);
  if (tab && await tab.evaluate(() => document.hidden)) throw new Error('Unlock the phone and keep Chrome in front.');
  if (args.schedule !== undefined) {
    await call('show', scene);
    console.log('Saving schedule in', folder);
    const start = Number(args.schedule);
    const trace = await traceFlight(page, args.android!, start);
    save('schedule.json', { report: await call('report', {}), start, ...trace });
    const summary = summarize(trace);
    save('summary.json', summary);
    console.log(trace.frames.length, trace.events.length, trace.buffer);
    console.table(summary.rows);
    const mean = (key: keyof typeof summary.samples[number]) =>
      Math.round(100 * summary.samples.reduce((sum, row) => sum + row[key], 0) / summary.samples.length) / 100;
    console.log('Mean ms', {
      interval: mean('interval'), draw: mean('draw'), gap: mean('gap'),
      running: mean('running'), ready: mean('ready'), sleep: mean('sleep'),
    });
    console.log(summary.samples.length, 'frames, slowest first');
    console.table([...summary.samples].sort((a, b) => b.interval - a.interval).slice(0, 5));
    return;
  }
  if (capture && !args.submissions) {
    console.log('Saving profiles in', folder);
    const result = await call<BenchResult>('profileFrames', scene);
    const report = await call('report', { [scene]: result });
    save('frames.json', { scene, options: { ...args, android: !!args.android }, report });
    if (!result.settled || result.interrupted) console.warn('Unsettled or interrupted capture. Repeat before comparing.');
    console.log(result.width, result.height, result.fps, result.cpu, result.layers);
  }
  const moving = await call<boolean>('show', scene);
  if (args.submissions) {
    console.log('Saving submission counts in', folder);
    const counts = await page.evaluate(submissions, { moving, fences: false });
    const report = await call('report', {});
    save('submissions.json', { scene, report, ...counts });
    console.table(counts.materials?.slice(0, top));
    await call('show', scene);
    const result = await page.evaluate(submissions, { moving, fences: true });
    save('fences.json', result);
    console.log('Pending fences', result.pending, 'of', result.samples?.length);
    return;
  }
  const frame = () => page.evaluate<number>('globalThis.__bench.scene().getFrameId()');
  /** Lets the game run; how many frames it drew. */
  const wait = async () => {
    if (moving) return call<number>('follow');
    const from = await frame();
    await page.waitForTimeout(ms);
    return await frame() - from;
  };
  console.log(`# ${scene}, ${args.preset}, ${args.aircraft} (dev server, native speed)`);
  const cdp = await page.context().newCDPSession(page);
  await cpu(cdp, wait);
  if (moving) await call('show', scene);
  await garbage(cdp, wait);
  // The meshes the view's camera drew (camera, or previewCam for the bench's own views): the last can be the radio screen's.
  await page.evaluate(`new Promise((done, fail) => {
    setTimeout(() => fail(new Error('No frame of the view in 20 s: no meshes listed')), 20000);
    const scene = __bench.scene();
    const seen = scene.onAfterActiveMeshesEvaluationObservable.add(() => {
      if (!scene.activeCamera || scene.activeCamera.name.startsWith('radio')) return;
      const active = scene.getActiveMeshes();
      globalThis.__mainDrawn = active.data.slice(0, active.length);
      scene.onAfterActiveMeshesEvaluationObservable.remove(seen);
      done();
    });
  })`);
  console.log(await page.evaluate<string>(`(() => {
    const scene = __bench.scene(), textures = scene.getEngine().getLoadedTexturesCache();
    const size = (t) => t.width * t.height * Math.max(1, t.depth || 1);
    const kinds = {}, kind = (m) => m.name.replace(/@.*/, '').replace(/[-\\d.,]+/g, '#');
    const candidates = scene.getActiveMeshCandidates(), drawn = globalThis.__mainDrawn;
    const group = (mesh) => kinds[kind(mesh)] ??= { looked: 0, drawn: 0, disabled: 0, hidden: 0 };
    // Check whether filtering hidden pools or tiles earlier could shrink the scan.
    for (let i = 0; i < candidates.length; i++) {
      const mesh = candidates.data[i], k = group(mesh);
      k.looked++;
      if (!mesh.isEnabled()) k.disabled++;
      else if (!mesh.isVisible) k.hidden++;
    }
    for (const mesh of drawn) group(mesh).drawn++;
    const skipped = (k) => k.disabled || k.hidden ? ' (disabled ' + k.disabled + ', enabled but invisible ' + k.hidden + ')' : '';
    return '\\n## Textures, the largest\\n' + textures.sort((a, b) => size(b) - size(a)).slice(0, ${top})
      .map((t) => '  ' + (t.width + '×' + t.height).padEnd(12) + (t.generateMipMaps ? 'mipmaps  ' : '         ') + (t.label || t.url || '(drawn by the game)').slice(0, 90)).join('\\n')
      + '\\n\\n## Meshes: drawn by the main camera / looked through (' + drawn.length + ' / ' + candidates.length + ', ' + scene.meshes.length + ' in the scene)\\n'
      + Object.entries(kinds).sort((a, b) => b[1].drawn - a[1].drawn || b[1].looked - a[1].looked).slice(0, ${top})
        .map(([name, k]) => '  ' + (k.drawn + ' / ' + k.looked).padEnd(12) + name + skipped(k)).join('\\n');
  })()`));
}
try {
  await profile();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await tab?.close().catch(() => {});
  await browser?.close().catch(() => {});
  if (forward) try { adb('forward', '--remove', 'tcp:' + forward); } catch (err) { console.warn(err); }
  if (reversed) try { adb('reverse', '--remove', port); } catch (err) { console.warn(err); }
  await server.close();
}
process.exit();
