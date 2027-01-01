// The performance benchmark and regression test (docs/PERFORMANCE.md): builds the game, flies
// the scenes of src/dev/bench.ts in headless Chromium on this computer's GPU and
//   pnpm bench                    checks what does not depend on the computer (draw calls,
//                                 triangles, shadow maps redrawn, texture memory) against
//                                 e2e/bench-baseline.json, and shows the times. That run has the bundled
//                                 scenery only; after each preset, chase, ground, woods and flight once more
//                                 with Marshfield's scenery streamed from the geodata server, as a player has
//                                 it: not checked, never failing. --no-streamed, --map, --against and
//                                 --software leave it out; --only: of those scenes, the ones it names
//   pnpm bench --save             keeps these as the new baseline
//   pnpm bench --against main~3   builds that commit too, runs both in turns, and compares the
//                                 times and the pictures
//   pnpm bench --menu             how long the aircraft take to show in the start menu, and the
//                                 flight to start; with --against, before and after
//   pnpm bench --first            how smooth the menu, until Fly (--fly 10: s after its aircraft is there), and the flight's first 30 s are, as played: scenery streamed,
//                                 --browser firefox (or chromium), filling the main screen (Chromium: without a window, --size 3440x1440), --map marshfield,
//                                 cold and warm (--cold: only that); --why: what ran in the longest frames (e2e/benchFirst.ts); --against REF:
//                                 before and after, in turns (REF,REF: each); --on SERIAL: in the Chrome of a phone on USB; --map, --browser and --fly take several, as 1.5,10; --url: of a game already served, builds nothing
//   pnpm bench --serve            serves the build on the LAN, for a phone or a headset: to measure, or
//                                 without /b to play, with bug reports and telemetry to this computer's API
//   pnpm bench --station          an address for a laptop to keep open in full screen, where it waits
//   pnpm bench --on satellite     measures there: no one has to touch it. Builds this copy, waits its turn,
//                                 shows the results; satellite,pavilion: on both; with --against: that commit first,
//                                 then this one; --layers: also what each layer of the scenes costs (slower)
//   pnpm bench --on SERIAL        the same on a phone, a tablet or a Quest on USB (adb devices), Quest worn or not:
//                                 it locks it, opens and closes its own tab; --app: in the dev app, at the
//                                 screen's full speed (the S21 Ultra)
//   pnpm bench --on SERIAL --vr   in immersive VR on a Quest, worn or not (e2e/vr.ts): the headset's own frame rate, late
//                                 frames and GPU time, and a picture of both eyes at each scene; with --against and --runs in turns
//   pnpm bench --results          shows what devices measured last, by any copy of the repo on this
//                                 computer, and their stutters; --device s21: of one;
//                                 --details: also loading, and the long frames
//   pnpm bench --history          a line for each run kept, with its commit, to compare changes;
//                                 --device, --preset, --only (scenes), --commit 6b492e5f
//                                 --note "no normal map", with any run or --serve, is shown there
//   pnpm bench --servers          the benchmark servers running now, and the commit each serves
// Options: --preset low,medium,high (all; with --against: high), --aircraft tourer,
// --throttle 4 (the CPU slowed this many times, nearer to a phone), --runs 3 (--against: 4 of each, in turns first and second; with --on 1),
// --map kbos, ksfo, national-mall, grand-canyon, monument-valley, hoover-dam or lszh (downtown Boston, San Francisco, Washington's Mall, the Grand Canyon, Monument Valley, the Hoover Dam, Zurich and the Alps, the scenery from the geodata server on this computer),
// --only flight,ground (scenes), --season summer (or autumn: a lower sun, longer shadows),
// --tree-set library-models (another set of trees than the game's: docs/TREES.md; also with --on), --tree-near 0 (how many of
// its nearest are models); neither is checked against the baseline,
// --size 360x594, --software (drawn by the processor: work then shows what the pixels cost,
// as on a phone with a slow GPU; not checked against the baseline).
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Browser, Page } from 'playwright';
import { preview, type Plugin } from 'vite';
import type { BenchReport, BenchResult } from '../src/dev/bench.ts';
import { mapOfScenes } from '../src/dev/benchScenes.ts';
import { GAME_TREES } from '../src/dev/treeSet.ts';
import { currentVersion } from '../version.ts';
import { help } from '../../../scripts/help.ts';
import { measureFirst, showFirst, type FirstTimes } from './benchFirst.ts';
import { measureMenu, type MenuTimes } from './benchMenu.ts';
import { showHistory, showResults, showServers } from './benchResults.ts';
import { isSelfContained } from '@f-light/core/maps';
import { knownSeason, launch, openGame, perf, root } from './game.ts';
import { openPlaces } from '../placesProxy.ts';
import { devFeaturesOf } from '../devFeatures.ts';
import { announce, removeOldBuilds, saveResult, thisCopy } from './perfStore.ts';
import { createStation, runOnStation, STATION_PORT, waitingPages } from './station.ts';
import { line, median } from './table.ts';
import { runOnUsb, usbDevices, withDevice } from './usb.ts';
import { runInVr } from './vr.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'), // pnpm passes its own -- on
  options: {
    save: { type: 'boolean' }, first: { type: 'boolean' }, why: { type: 'boolean' }, cold: { type: 'boolean' }, fly: { type: 'string', default: '10' }, browser: { type: 'string', default: 'firefox' }, url: { type: 'string' }, menu: { type: 'boolean' }, serve: { type: 'boolean' }, results: { type: 'boolean' },
    history: { type: 'boolean' }, servers: { type: 'boolean' }, station: { type: 'boolean' }, on: { type: 'string' }, vr: { type: 'boolean' }, layers: { type: 'boolean' }, commit: { type: 'string' }, note: { type: 'string' }, against: { type: 'string' },
    preset: { type: 'string' }, aircraft: { type: 'string', default: 'tourer' }, only: { type: 'string' }, season: { type: 'string', default: 'summer' },
    size: { type: 'string' }, software: { type: 'boolean' }, device: { type: 'string' }, map: { type: 'string' }, details: { type: 'boolean' },
    app: { type: 'boolean' }, 'tree-set': { type: 'string' }, 'tree-near': { type: 'string' }, 'no-streamed': { type: 'boolean' },
    throttle: { type: 'string', default: '4' }, runs: { type: 'string' }, port: { type: 'string', default: '4318' },
  },
});

knownSeason(args.season);
if (args.only && !args.history) args.map = mapOfScenes(args.only.split(','), args.map); // --only crissyField is enough
args.size ??= args.first ? '3440x1440' : '1600x900';
/** Another set of trees than the game's, as src/dev/treeSet.ts reads it. */
const set = args['tree-set'] === GAME_TREES ? undefined : args['tree-set'];
const trees = { ...(set && { tree_set: set }), ...(args['tree-near'] && { tree_near: args['tree-near'] }) };
const otherTrees = Object.values(trees).length > 0;
if (args['tree-near'] && !/^\d{1,3}$/.test(args['tree-near'])) throw new Error('--tree-near: how many trees, such as 0 or 16');
const note = [args.note, set && `trees ${set}`, args['tree-near'] && `${args['tree-near']} near`].filter(Boolean).join(', ');
if (note) process.env.FLIGHT_PERF_NOTE = note; // what the results kept say of it (perfStore.ts)

/** The home field once more, with the scenery around it streamed: the baseline's run has none, so it draws less than a player sees. */
const STREAMED = { map: 'marshfield', scenes: ['chase', 'ground', 'woods', 'flight'] };
/** Those to measure in this run: none with options that are about another map, or about comparing. */
const streamed = args['no-streamed'] || args.map || args.against || args.software ? []
  : STREAMED.scenes.filter((name) => args.only?.split(',').includes(name) ?? true);

/** Why this computer's places server can't give a map's scenery; undefined when it can. */
async function noScenery(map: string) {
  if (isSelfContained(map)) return undefined;
  const lists = await Promise.all(['index', 'drafts'].map(async (list) => {
    const res = await fetch(`http://127.0.0.1:${process.env.GEODATA_PORT ?? 8790}/places/${list}.json`, { signal: AbortSignal.timeout(20_000) });
    return ((await res.json()) as { places: { slug: string }[] }).places;
  })).catch(() => undefined);
  if (!lists) return 'The scenery\'s server does not answer: pnpm --filter geodata dev';
  const slugs = lists.flat().map(({ slug }) => slug);
  return slugs.includes(map) ? undefined : `The places server has no map ${map}; it has ${slugs.join(', ')}`;
}

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const baselineFile = join(root, 'e2e', 'bench-baseline.json');

type Reports = Record<string, BenchReport>; // by preset
/**
 * The same in every run and on every computer, so a little more fails: over this share, and at least this much. Of the shadow
 * maps only the scenery's: how often they are drawn goes by the way flown, the aircraft's by the frames there was time for.
 */
const GATED = { draws: [0.01, 2], maxDraws: [0.01, 3], triangles: [0.01, 1], shadowDraws: [0, 1], textures: [0.01, 1], buffers: [0.02, 50] } as const;
type Gated = keyof typeof GATED;
type Baseline = Record<string, Record<string, Record<Gated, number>>>;

/** pnpm and npx are scripts on Windows: they need a shell, so nothing here comes from outside but the ref, checked first. */
const run = (cwd: string, command: string, env: Record<string, string> = {}) => execFileSync(command, { cwd, shell: true, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } });

/**
 * --serve: without ?bench in the address the game is there to be played, as pnpm preview --dev: every developer feature, the
 * scenery streamed from this computer's places server, and bug reports and telemetry to its API, both through the page's own
 * server. With ?bench it has none of this (src/platform/api.ts, devFeatures.ts, placesBase.ts).
 */
const PLAYED = { VITE_API_URL: '/api', VITE_PLACES_BASE_URL: 'places-dev', F_LIGHT_DEV_FEATURES: devFeaturesOf(['--dev']).join() };

const builds = join(perf, 'builds');
/** Other commits' files while they are built, of every copy of the repo on this computer. */
const checkouts = join(tmpdir(), 'f-light-bench');
const made: string[] = [];
function build(web: string, name: string, env?: Record<string, string>) {
  // Its process in the name: other runs here leave it alone, and the next one after it deletes it.
  const outDir = join(builds, `${name}-${process.pid}`);
  console.log(`Building ${name}…`);
  run(web, `pnpm exec vite build --mode bench --logLevel error ${args.why ? '--minify false ' : ''}--emptyOutDir --outDir "${outDir}"`, env);
  made.push(outDir);
  return outDir;
}

/** Builds another commit, in a worktree of its own that is removed after. */
function buildRef(ref: string) {
  const sha = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { cwd: repo, encoding: 'utf8' }).trim();
  removeOldBuilds(checkouts); // left by a run that was stopped
  const tree = join(checkouts, `${sha.slice(0, 7)}-${process.pid}`); // its process in the name, as build's: another copy may build the same commit now
  execFileSync('git', ['worktree', 'add', '--detach', tree, sha], { cwd: repo, stdio: 'ignore' });
  try {
    if (!existsSync(join(tree, 'apps/web/src/dev/bench.ts'))) throw new Error(`${ref} is from before the benchmark: it can't be compared.`);
    run(tree, 'pnpm install --prefer-offline --frozen-lockfile');
    // Not in git: a phone or headset draws them, so both builds have this copy's.
    const tiles = 'apps/web/public/tiles';
    if (existsSync(join(repo, tiles))) cpSync(join(repo, tiles), join(tree, tiles), { recursive: true });
    return build(join(tree, 'apps/web'), sha.slice(0, 7), args.first ? PLAYED : undefined);
  } finally {
    removeTree(tree);
  }
}
/** Not git worktree remove: on Windows it leaves the packages' links behind, and the next run stops at them. */
function removeTree(tree: string) {
  rmSync(tree, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // links are removed, not followed
  execFileSync('git', ['worktree', 'prune'], { cwd: repo });
}

/** On this port, or the next free one: another may be serving to a device. lan: to other devices too, with the API (PLAYED). */
async function serve(outDir: string, port: number, lan = false) {
  // Left out, the proxy is the dev server's (vite.config.ts), which has the API.
  const server = await preview({ root, logLevel: 'warn', build: { outDir }, preview: { port, host: lan ? '0.0.0.0' : '127.0.0.1', ...(!lan && { proxy: openPlaces() }) } });
  return { url: server.resolvedUrls!.local[0], server };
}

/** The address a laptop keeps open; the jobs' builds come through it (station.ts). Runs until it is stopped. */
async function station() {
  if (await waitingPages()) throw new Error(`A station runs already, on port ${STATION_PORT}: one is enough for every copy.`);
  const version = currentVersion(), outDir = build(root, 'station'), { handle } = createStation(version);
  const plugin: Plugin = { name: 'bench-station', enforce: 'pre', configurePreviewServer: (server) => { server.middlewares.use(handle); } };
  const server = await preview({ root, logLevel: 'warn', plugins: [plugin], build: { outDir }, preview: { port: STATION_PORT, strictPort: true, host: '0.0.0.0' } });
  console.log('\nOpen this on the laptop (same Wi-Fi), press the button and leave it:\n');
  for (const lan of server.resolvedUrls?.network ?? []) console.log(`    ${lan}`);
  console.log('\nThen, in any copy: pnpm bench --on NAME. Ctrl+C stops this.');
  await new Promise(() => {});
}

/** Measures these builds, one after the other, on each of the devices: on USB, or waiting at the station. Whether all went well. */
async function onDevices(devices: string[], targets: { url: string; note?: string }[], presets: string[]) {
  const jobs: string[] = [], usb = usbDevices();
  const query = Object.fromEntries(Object.entries({
    scenes: args.only, map: args.map, aircraft: args.aircraft, season: args.season, layers: args.layers ? '1' : undefined, ...trees,
  }).filter((pair): pair is [string, string] => !!pair[1]));
  // A second job for each build: the home field with its scenery streamed (STREAMED).
  const leftOut = streamed.length ? await noScenery(STREAMED.map) : undefined;
  if (leftOut) console.log(`No run with the scenery streamed. ${leftOut}`);
  const queries = streamed.length && !leftOut ? [query, { ...query, map: STREAMED.map, scenes: streamed.join() }] : [query];
  const failed = (await Promise.all(devices.map(async (device) => {
    const wrong: string[] = [], onUsb = usb.includes(device);
    const measureAll = async () => {
      // As often as asked, once if not: in turns, so its heat falls on both builds.
      const order = Array.from({ length: Number(args.runs ?? 1) }, (_, i) => inTurn(targets, i)).flat();
      for (const { url, note } of order) {
        for (const [second, asked] of queries.entries()) {
          const id = randomUUID().slice(0, 8), from = thisCopy();
          const say = (text: string) => console.log(`${device}, ${note ? `${note}, ` : ''}${second ? 'scenery streamed, ' : ''}${text}`);
          jobs.push(id);
          from.note = [note, from.note].filter(Boolean).join(', ') || undefined;
          const bad = args.vr ? await runInVr({ id, serial: device, url: new URL(url).origin, presets, query: asked, from, app: false }, say)
            : onUsb ? await runOnUsb({ id, serial: device, url: new URL(url).origin, presets, query: asked, from, app: !!args.app }, say)
            : await runOnStation({ id, device, port: Number(new URL(url).port), presets, query: asked, from }, say);
          if (second) bad.forEach((one) => say(`failed: ${one}`)); // shown, but it fails nothing
          else wrong.push(...bad);
        }
      }
    };
    if (onUsb) await withDevice(device, measureAll).catch((err) => wrong.push(err instanceof Error ? err.message : String(err))); // held by another copy
    else await measureAll();
    return wrong.map((one) => `${device}, ${one}`);
  }))).flat();
  showHistory({ jobs });
  for (const one of failed) console.error(`Failed: ${one}`);
  return !failed.length;
}

/** One run of the scenes; shots: also takes a picture at the end of each, into this folder. around: the run of STREAMED. */
async function measure(browser: Browser, url: string, preset: string, shots?: string, around = false): Promise<BenchReport> {
  const [width, height] = args.size!.split('x').map(Number);
  const map = around ? STREAMED.map : args.map;
  const { page, names: all, call } = await openGame(browser, url, { preset, aircraft: args.aircraft!, season: args.season!, size: { width, height }, ...trees, ...(map && { map, world: true }) });
  const cdp = await page.context().newCDPSession(page);
  try {
    const names = around ? streamed : args.only?.split(',') ?? all;
    const wrong = names.filter((name) => !all.includes(name));
    if (wrong.length) throw new Error(`No scene ${wrong.join(', ')}; there are ${all.join(', ')}`);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(args.throttle) });
    const scenes: Record<string, BenchResult> = {};
    for (const name of names) {
      scenes[name] = await call<BenchResult>('runWhole', name);
      if (shots) {
        mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: join(shots, `${preset}-${name}${around ? '-streamed' : ''}.png`) });
      }
    }
    return await call<BenchReport>('report', scenes);
  } finally {
    await page.close();
  }
}

/** The share of pixels that differ visibly between two pictures, worked out in the browser. */
async function difference(page: Page, a: string, b: string) {
  const urls = [a, b].map((file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`);
  return page.evaluate(async (pictures) => {
    const [one, two] = await Promise.all(pictures.map(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = new OffscreenCanvas(img.width, img.height), c = canvas.getContext('2d')!;
      c.drawImage(img, 0, 0);
      return c.getImageData(0, 0, img.width, img.height).data;
    }));
    let differ = 0;
    for (let i = 0; i < one.length; i += 4) {
      if (Math.abs(one[i] - two[i]) + Math.abs(one[i + 1] - two[i + 1]) + Math.abs(one[i + 2] - two[i + 2]) > 48) differ++;
    }
    return differ / (one.length / 4);
  }, urls);
}

function showTimes(report: BenchReport) {
  const map = report.map ? `, ${report.map}${isSelfContained(report.map) ? '' : ' with the scenery around it streamed'} (not in the baseline)` : '';
  console.log(`\n${report.preset}${map}, ${report.aircraft}, CPU ${args.throttle}× slower, ${report.width}×${report.height}, ${report.gpu}`);
  console.log(`loaded in ${(report.loaded / 1000).toFixed(1)} s`);
  console.log(line(['ms', 'cpu', 'cpu p95', 'cpu max', 'sim', 'scenery', 'culling', 'work', 'draws', 'k tris', 'tex MB', 'KB/frame', 'shades', 'in them', 'trees', 'buildings', 'ground']));
  for (const [name, r] of Object.entries(report.scenes)) {
    console.log(line([name, r.cpu.median, r.cpu.p95, r.cpu.max, r.sim, r.scenery, r.culling, r.work!.all, r.draws, r.triangles, r.textures, r.garbage ?? '-', `${r.shadowDraws}+${r.aircraftShadowDraws}`, r.shadowCalls, r.layers!.trees ?? '?', r.layers!.buildings ?? '?', r.layers!.ground ?? '?']));
  }
}

/** Lists what changed from the baseline; true when something got worse. */
function checkBaseline(reports: Reports) {
  const baseline: Baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : {};
  let worse = false, better = false;
  for (const [preset, { scenes }] of Object.entries(reports)) {
    for (const [name, result] of Object.entries(scenes)) {
      const before = baseline[preset]?.[name];
      if (!before) {
        console.log(`${preset} ${name}: not in the baseline (pnpm bench --save)`);
        worse = true;
        continue;
      }
      for (const [key, [share, least]] of Object.entries(GATED) as [Gated, readonly [number, number]][]) {
        const change = result[key] - before[key];
        if (Math.abs(change) <= Math.max(before[key] * share, least)) continue;
        // No shadow map drawn on the way, where some were: the shadows are gone, or not found and so not counted.
        const bad = change > 0 || (key === 'shadowDraws' && !result[key]);
        console.log(`${bad ? 'WORSE ' : 'better'} ${preset} ${name}: ${key} ${before[key]} → ${result[key]}`);
        if (bad) worse = true;
        else better = true;
      }
    }
  }
  if (worse) console.log('\nMeant to cost more? pnpm bench --save, and say why in the commit.');
  else if (better) console.log('\nCheaper than the baseline: keep it with pnpm bench --save.');
  else console.log('\nNo change from the baseline.');
  return worse;
}

/** The usual run, for the other copies to compare theirs with (--history); not one with options of its own. */
function keep(reports: BenchReport[]) {
  if (otherTrees || args.software || args.size !== '1600x900' || args.throttle !== '4' || args.aircraft !== 'tourer' || args.season !== 'summer') return;
  const session = new Date().toISOString().slice(0, 19);
  for (const report of reports) saveResult({ ...report, session, name: hostname(), screen: 'bench' });
}

function saveBaseline(reports: Reports) {
  const baseline: Baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : {};
  for (const [preset, { scenes }] of Object.entries(reports)) {
    baseline[preset] = {
      ...(args.only ? baseline[preset] : {}),
      ...Object.fromEntries(Object.entries(scenes).map(([name, r]) => [
        name, Object.fromEntries(Object.keys(GATED).map((key) => [key, r[key as Gated]])) as Record<Gated, number>,
      ])),
    };
  }
  writeFileSync(baselineFile, `${JSON.stringify(baseline, null, 1)}\n`);
  console.log(`\nSaved ${baselineFile}`);
}

/** How often each build is measured: an even number for two, so each is as often first as second. */
const runs = Number(args.runs ?? (args.against ? 4 : 3));
/** The builds in the order of this run: the other way round every second time. */
const inTurn = <T>(builds: readonly T[], run: number) => (run % 2 ? [...builds].reverse() : builds);
/** The median; of an even number of runs, halfway between the middle two. */
const middle = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b), half = sorted.length / 2;
  return Math.round((sorted[Math.ceil(half) - 1] + sorted[Math.floor(half)]) * 50) / 100;
};

/** Both builds in turns, so the computer's own ups and downs fall on both; and in turns first, as whichever runs second measures slower. */
async function compare(browser: Browser, before: string, after: string, presets: string[]) {
  const shots = { before: join(perf, 'shots', 'before'), after: join(perf, 'shots', 'after') };
  rmSync(join(perf, 'shots'), { recursive: true, force: true });
  const page = await browser.newPage();
  for (const preset of presets) {
    const seen: Record<'before' | 'after', BenchReport[]> = { before: [], after: [] };
    for (let i = 0; i < runs; i++) {
      for (const [side, url] of inTurn([['before', before], ['after', after]] as const, i)) {
        console.log(`${preset}: run ${i + 1} of ${runs}, ${side}`);
        seen[side].push(await measure(browser, url, preset, i ? undefined : shots[side]));
      }
    }
    console.log(`\n${preset}, ${args.aircraft}, CPU ${args.throttle}× slower: median of ${runs} runs each, before → after (* more than the runs differ among themselves)`);
    for (const name of Object.keys(seen.before[0].scenes)) {
      const cells: string[] = [];
      for (const [label, of] of [
        ['cpu', (r) => r.cpu.median], ['cpu p95', (r) => r.cpu.p95], ['work', (r) => r.work?.all ?? 0],
        ['frames', (r) => r.frames], ['shadow draws', (r) => r.shadowDraws],
        ['draws', (r) => r.draws], ['k tris', (r) => r.triangles], ['tex MB', (r) => r.textures], ['KB/frame', (r) => r.garbage ?? 0],
      ] as [string, (r: BenchResult) => number][]) {
        const a = seen.before.map((r) => of(r.scenes[name])), b = seen.after.map((r) => of(r.scenes[name]));
        const apart = Math.min(...a) > Math.max(...b) || Math.min(...b) > Math.max(...a);
        cells.push(`${label} ${middle(a)} → ${middle(b)}${apart ? '*' : ''}`);
      }
      const file = `${preset}-${name}.png`;
      const differs = await difference(page, join(shots.before, file), join(shots.after, file));
      console.log(`  ${name.padEnd(16)} ${cells.join('   ')}   picture ${(differs * 100).toFixed(2)}% different`);
      const each = (of: (r: BenchResult) => number) => `${seen.before.map((r) => of(r.scenes[name])).join(' ')} → ${seen.after.map((r) => of(r.scenes[name])).join(' ')}`;
      console.log(`  ${''.padEnd(16)} each run: cpu ${each((r) => r.cpu.median)}   cpu p95 ${each((r) => r.cpu.p95)}`);
    }
  }
  console.log(`\nPictures: ${join(perf, 'shots')}`);
}

/** The start menu and the start of a flight, of one build or two in turns: the median of the runs, in seconds. */
async function menu(browser: Browser, urls: Record<string, string>, presets: string[]) {
  const [width, height] = args.size!.split('x').map(Number);
  for (const preset of presets) {
    const seen: Record<string, MenuTimes[]> = {};
    for (let i = 0; i < runs; i++) {
      for (const [side, url] of inTurn(Object.entries(urls), i)) {
        (seen[side] ??= []).push(await measureMenu(browser, url, { preset, throttle: Number(args.throttle), size: { width, height } }));
      }
    }
    console.log(`\n${preset}, CPU ${args.throttle}× slower: median of ${runs} runs, s`);
    console.log(line(['', 'preview', 'next one', 'to flying', 'its model', 'held', 'longest']));
    for (const [side, times] of Object.entries(seen)) {
      console.log(line([side, ...(['preview', 'next', 'fly', 'model', 'held', 'longest'] as const).map((key) => (middle(times.map((r) => r[key])) / 1000).toFixed(2))]));
    }
  }
}

/** The first seconds of the menu and of a flight, of one build or two in turns: the median of the runs. */
async function first(urls: Record<string, string>, presets: string[]) {
  for (const map of (args.map ?? STREAMED.map).split(',')) for (const browser of args.on ? ['chromium'] : args.browser.split(',')) for (const fly of args.fly.split(',')) await firstOf(urls, presets, map, browser, fly);
}
async function firstOf(urls: Record<string, string>, presets: string[], map: string, browser: string, fly: string) {
  const [width, height] = args.size!.split('x').map(Number);
  const missing = await noScenery(map);
  if (missing) throw new Error(missing);
  for (const preset of presets) {
    const seen: Record<string, FirstTimes[]> = {};
    for (let i = 0; i < runs; i++) {
      for (const [side, url] of inTurn(Object.entries(urls), i)) {
        console.log(`${map}, ${preset}: run ${i + 1} of ${runs}, ${side}`);
        const times = await measureFirst(url, { browser, preset, map, aircraft: args.aircraft, size: { width, height }, why: !!args.why, menuMs: Number(fly) * 1000, coldOnly: !!args.cold, on: args.on });
        for (const [state, one] of Object.entries(times)) (seen[`${side} ${state}`] ??= []).push(one);
        if (runs > 1) showFirst(times);
      }
    }
    const of = (list: FirstTimes[], part: 'menu' | 'turning' | 'flight') => Object.fromEntries((['longest', 'at', 'over17', 'over25', 'over33', 'over50', 'lost'] as const).map((key) => [key, middle(list.map((r) => r[part][key]))])) as unknown as FirstTimes['menu'];
    console.log(`\n${map}, ${preset}, ${args.on ?? browser}${!args.on && browser === 'chromium' ? `, ${args.size}` : ''}, Fly after ${fly} s: median of ${runs} runs`);
    showFirst(Object.fromEntries(Object.keys(urls).flatMap((side) => ['cold', 'warm'].filter((state) => seen[`${side} ${state}`]).map((state) => {
      const list = seen[`${side} ${state}`];
      return [`${side} ${state}`, { shown: middle(list.map((r) => r.shown)), turns: middle(list.map((r) => r.turns)), playable: middle(list.map((r) => r.playable)), menu: of(list, 'menu'), turning: of(list, 'turning'), flight: of(list, 'flight'), whole: middle(list.map((r) => r.whole)) }];
    }))));
  }
}

if (args.servers) {
  if (!showServers()) console.log('No benchmark server is running: pnpm bench --serve');
  process.exit();
}
if (args.history || args.results) {
  if (args.history) showHistory({ device: args.device, commit: args.commit, presets: args.preset?.split(','), scenes: args.only?.split(',') });
  else showResults(args.device, !!args.details, args.commit);
  process.exit();
}

if (args.vr && (!args.on || args.layers || args.app)) {
  console.error('--vr goes with --on SERIAL, and not with --layers or --app');
  process.exit(1);
}
const presets = args.preset?.split(',') ?? (args.against ? ['high'] : ['low', 'medium', 'high']);
const servers: { close(): Promise<void> }[] = [];
let browser: Browser | undefined;
let failed = false;
try {
  removeOldBuilds(builds);
  if (args.station) await station();
  const devices = args.first ? undefined : args.on?.split(',');
  if (devices) {
    const usb = usbDevices(), atStation = devices.some((device) => !usb.includes(device));
    if (args.vr && atStation) throw new Error('--vr: only on a headset adb sees (adb devices), by its serial');
    const pages = atStation ? await waitingPages() : [];
    if (!pages) throw new Error(`Not on USB: ${devices.filter((device) => !usb.includes(device)).join(', ')}; and no station runs on this computer: pnpm bench --station`);
    const missing = args.map ? await noScenery(args.map) : undefined;
    if (missing) throw new Error(missing);
    for (const { name, browser, ready, noGraphics, busy } of pages) console.log(`At the station: ${name}, ${browser}${noGraphics ? ', graphics off: restart that browser' : busy ? ', measuring' : ready ? ', waiting' : ', not in full screen'}`);
  }
  if (args.first && args.url) {
    await first(Object.fromEntries(args.url.split(',').map((url, i) => [i ? `now ${i}` : 'now', url])), presets);
    process.exit();
  }
  const refBuilds = (args.against?.split(',') ?? []).map((ref) => ({ ref, dir: buildRef(ref) }));
  if (refBuilds.length > 1 && !args.first) throw new Error('--against: one commit, several only with --first');
  const version = currentVersion(); // as the build stamps it
  const here = args.serve ? build(root, 'serve', PLAYED) : args.first ? build(root, 'first', PLAYED) : build(root, 'here');
  // Each copy of the repo has its own port to serve on (cadet-env-1: 4321), so the address stays as it was.
  const { url, server } = await serve(here, args.serve ? 4320 + Number(/\d+$/.exec(thisCopy().copy)?.[0] ?? 9) : Number(args.port), args.serve);
  servers.push(server);
  if (trees.tree_set) {
    const sets = await fetch(`${url}tree-set/`).then((res) => res.json() as Promise<string[]>);
    if (!sets.includes(trees.tree_set)) throw new Error(`No tree set ${trees.tree_set}, so no trees would be drawn; there are ${sets.join(', ')} (pnpm tree-set makes one)`);
  }
  if (args.serve) {
    console.log('\nOpen this in the device\'s browser (same Wi-Fi) and tap Start:\n');
    const urls = (server.resolvedUrls?.network ?? []).map((lan) => `${lan}${args.map === 'kbos' ? 'boston' : args.map ? `b?map=${args.map}` : 'b'}`);
    for (const lan of urls) console.log(`    ${lan}`);
    console.log('\nTo play instead, as pnpm preview --dev, with the scenery streamed from here, bug reports and the flight log (pnpm bug-reports, pnpm stats): the same address without its last part.');
    announce(urls, version);
    showServers();
    console.log('\nIt says when it is done; then: pnpm bench --results. Ctrl+C stops this.');
    await new Promise(() => {});
  }
  const others: Record<string, string> = {};
  for (const [i, { ref, dir }] of refBuilds.entries()) {
    const at = await serve(dir, Number(args.port) + 1 + i);
    servers.push(at.server);
    others[refBuilds.length > 1 ? ref : 'before'] = at.url;
  }
  const other = refBuilds.length ? { url: others[refBuilds.length > 1 ? refBuilds[0].ref : 'before'] } : undefined;
  if (!devices && !args.first) browser = await launch(args.software);
  if (devices) failed = !await onDevices(devices, other ? [{ url: other.url, note: `before (${args.against})` }, { url, note: 'after' }] : [{ url }], presets);
  else if (args.first) await first(other ? { ...others, after: url } : { now: url }, presets);
  else if (args.menu) await menu(browser!, other ? { before: other.url, after: url } : { now: url }, presets);
  else if (other) await compare(browser!, other.url, url, presets);
  else {
    const reports: Reports = {}, around: BenchReport[] = [];
    const leftOut = streamed.length ? await noScenery(STREAMED.map) : undefined;
    const shots = join(perf, 'shots', 'last');
    for (const preset of presets) {
      showTimes(reports[preset] = await measure(browser!, url, preset, shots));
      if (!streamed.length || leftOut) continue;
      try {
        const report = await measure(browser!, url, preset, shots, true);
        showTimes(report);
        around.push(report);
      } catch (err) {
        console.log(`\n${preset}: the run with the scenery streamed failed. ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (leftOut) console.log(`\nNo table with the scenery streamed. ${leftOut}`);
    mkdirSync(perf, { recursive: true });
    writeFileSync(join(perf, 'last.json'), `${JSON.stringify(reports, null, 1)}\n`);
    keep([...Object.values(reports), ...around]);
    console.log('');
    if (args.map) console.log('Not checked against the baseline, which is of the usual map.');
    else if (otherTrees) console.log('Not checked against the baseline, which is of the game\'s own trees.');
    else if (args.save) saveBaseline(reports);
    else if (!args.software && args.size === '1600x900') failed = checkBaseline(reports);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  failed = true;
} finally {
  await browser?.close();
  for (const server of servers) await server.close();
  for (const outDir of made) rmSync(outDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
