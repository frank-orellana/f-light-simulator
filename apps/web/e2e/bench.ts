// The performance benchmark and regression test (docs/PERFORMANCE.md): builds the game, flies
// the scenes of src/dev/bench.ts in headless Chromium on this computer's GPU and
//   pnpm bench                    checks what does not depend on the computer (draw calls,
//                                 triangles, shadow maps redrawn, texture memory) against
//                                 e2e/bench-baseline.json, and shows the times
//   pnpm bench --save             keeps these as the new baseline
//   pnpm bench --against main~3   builds that commit too, runs both in turns, and compares the
//                                 times and the pictures
//   pnpm bench --menu             how long the aircraft take to show in the start menu, and the
//                                 flight to start; with --against, before and after
//   pnpm bench --serve            serves the build on the LAN, for a phone or a headset
//   pnpm bench --results          shows what devices measured last, by any copy of the repo on this
//                                 computer, and their stutters; --device s21: of one;
//                                 --details: also loading, and the long frames
//   pnpm bench --history          a line for each run kept, with its commit, to compare changes;
//                                 --device, --preset, --only (scenes), --commit 6b492e5f
//                                 --note "no normal map", with any run or --serve, is shown there
//   pnpm bench --servers          the benchmark servers running now, and the commit each serves
// Options: --preset low,medium,high (all; with --against: high), --aircraft tourer,
// --throttle 4 (the CPU slowed this many times, nearer to a phone), --runs 3 (--against: of each),
// --map kbos (downtown Boston, its scenery from the geodata server on this computer),
// --only flight,ground (scenes), --season summer (a lower sun, longer shadows: winter),
// --size 360x594, --software (drawn by the processor: work then shows what the pixels cost,
// as on a phone with a slow GPU; not checked against the baseline).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Browser, Page } from 'playwright';
import { preview } from 'vite';
import type { BenchReport, BenchResult } from '../src/dev/bench.ts';
import { currentVersion } from '../version.ts';
import { help } from '../../../scripts/help.ts';
import { measureMenu, type MenuTimes } from './benchMenu.ts';
import { showHistory, showResults, showServers } from './benchResults.ts';
import { launch, openGame, perf, root } from './game.ts';
import { openPlaces } from '../placesProxy.ts';
import { announce, removeOldBuilds, saveResult, thisCopy } from './perfStore.ts';
import { line, median } from './table.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'), // pnpm passes its own -- on
  options: {
    save: { type: 'boolean' }, menu: { type: 'boolean' }, serve: { type: 'boolean' }, results: { type: 'boolean' },
    history: { type: 'boolean' }, servers: { type: 'boolean' }, commit: { type: 'string' }, note: { type: 'string' }, against: { type: 'string' },
    preset: { type: 'string' }, aircraft: { type: 'string', default: 'tourer' }, only: { type: 'string' }, season: { type: 'string', default: 'summer' },
    size: { type: 'string', default: '1600x900' }, software: { type: 'boolean' }, device: { type: 'string' }, map: { type: 'string' }, details: { type: 'boolean' },
    throttle: { type: 'string', default: '4' }, runs: { type: 'string', default: '3' },
  },
});

if (args.note) process.env.FLIGHT_PERF_NOTE = args.note; // what the results kept say of it (perfStore.ts)

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const baselineFile = join(root, 'e2e', 'bench-baseline.json');

type Reports = Record<string, BenchReport>; // by preset
/** The same in every run and on every computer, so a little more fails: over this share, and at least this much. */
const GATED = { draws: [0.01, 2], maxDraws: [0.01, 3], triangles: [0.01, 1], shadowDraws: [0, 1], textures: [0.01, 1], buffers: [0.02, 50] } as const;
type Gated = keyof typeof GATED;
type Baseline = Record<string, Record<string, Record<Gated, number>>>;

/** pnpm and npx are scripts on Windows: they need a shell, so nothing here comes from outside but the ref, checked first. */
const run = (cwd: string, command: string) => execFileSync(command, { cwd, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });

const builds = join(perf, 'builds');
const made: string[] = [];
function build(web: string, name: string) {
  // Its process in the name: other runs here leave it alone, and the next one after it deletes it.
  const outDir = join(builds, `${name}-${process.pid}`);
  console.log(`Building ${name}…`);
  run(web, `pnpm exec vite build --mode bench --logLevel error --emptyOutDir --outDir "${outDir}"`);
  made.push(outDir);
  return outDir;
}

/** Builds another commit, in a worktree of its own that is removed after. */
function buildRef(ref: string) {
  const sha = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { cwd: repo, encoding: 'utf8' }).trim();
  const tree = join(tmpdir(), `f-light-bench-${sha.slice(0, 12)}`);
  removeTree(tree); // left by a run that was stopped
  execFileSync('git', ['worktree', 'add', '--detach', tree, sha], { cwd: repo, stdio: 'ignore' });
  try {
    if (!existsSync(join(tree, 'apps/web/src/dev/bench.ts'))) throw new Error(`${ref} is from before the benchmark: it can't be compared.`);
    run(tree, 'pnpm install --prefer-offline --frozen-lockfile');
    return build(join(tree, 'apps/web'), sha.slice(0, 7));
  } finally {
    removeTree(tree);
  }
}
/** Not git worktree remove: on Windows it leaves the packages' links behind, and the next run stops at them. */
function removeTree(tree: string) {
  rmSync(tree, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // links are removed, not followed
  execFileSync('git', ['worktree', 'prune'], { cwd: repo });
}

/** On this port, or the next free one: another may be serving to a device. */
async function serve(outDir: string, port: number, host = '127.0.0.1') {
  const server = await preview({ root, logLevel: 'warn', build: { outDir }, preview: { port, host, proxy: openPlaces() } });
  return { url: server.resolvedUrls!.local[0], server };
}

/** One run of the scenes; shots: also takes a picture at the end of each, into this folder. */
async function measure(browser: Browser, url: string, preset: string, shots?: string): Promise<BenchReport> {
  const [width, height] = args.size!.split('x').map(Number);
  const { page, names: all, call } = await openGame(browser, url, { preset, aircraft: args.aircraft!, season: args.season!, size: { width, height }, ...(args.map && { map: args.map, world: true }) });
  const cdp = await page.context().newCDPSession(page);
  try {
    const names = args.only ? args.only.split(',') : all;
    const wrong = names.filter((name) => !all.includes(name));
    if (wrong.length) throw new Error(`No scene ${wrong.join(', ')}; there are ${all.join(', ')}`);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(args.throttle) });
    const scenes: Record<string, BenchResult> = {};
    for (const name of names) {
      scenes[name] = await call<BenchResult>('runWhole', name);
      if (shots) {
        mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: join(shots, `${preset}-${name}.png`) });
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
  console.log(`\n${report.preset}, ${report.aircraft}, CPU ${args.throttle}× slower, ${report.width}×${report.height}, ${report.gpu}`);
  console.log(`loaded in ${(report.loaded / 1000).toFixed(1)} s`);
  console.log(line(['ms', 'cpu', 'cpu p95', 'cpu max', 'sim', 'scenery', 'culling', 'work', 'draws', 'k tris', 'tex MB', 'KB/frame', 'trees', 'buildings', 'ground']));
  for (const [name, r] of Object.entries(report.scenes)) {
    console.log(line([name, r.cpu.median, r.cpu.p95, r.cpu.max, r.sim, r.scenery, r.culling, r.work!.all, r.draws, r.triangles, r.textures, r.garbage ?? '-', r.layers!.trees ?? '?', r.layers!.buildings ?? '?', r.layers!.ground ?? '?']));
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
        console.log(`${change > 0 ? 'WORSE ' : 'better'} ${preset} ${name}: ${key} ${before[key]} → ${result[key]}`);
        if (change > 0) worse = true;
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
function keep(reports: Reports) {
  if (args.software || args.size !== '1600x900' || args.throttle !== '4' || args.aircraft !== 'tourer' || args.season !== 'summer') return;
  const session = new Date().toISOString().slice(0, 19);
  for (const report of Object.values(reports)) saveResult({ ...report, session, name: hostname(), screen: 'bench' });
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

/** Both builds in turns, so the computer's own ups and downs fall on both. */
async function compare(browser: Browser, before: string, after: string, presets: string[]) {
  const runs = Number(args.runs), shots = { before: join(perf, 'shots', 'before'), after: join(perf, 'shots', 'after') };
  rmSync(join(perf, 'shots'), { recursive: true, force: true });
  const page = await browser.newPage();
  for (const preset of presets) {
    const seen: Record<'before' | 'after', BenchReport[]> = { before: [], after: [] };
    for (let i = 0; i < runs; i++) {
      for (const [side, url] of [['before', before], ['after', after]] as const) {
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
        cells.push(`${label} ${median(a)} → ${median(b)}${apart ? '*' : ''}`);
      }
      const file = `${preset}-${name}.png`;
      const differs = await difference(page, join(shots.before, file), join(shots.after, file));
      console.log(`  ${name.padEnd(16)} ${cells.join('   ')}   picture ${(differs * 100).toFixed(2)}% different`);
    }
  }
  console.log(`\nPictures: ${join(perf, 'shots')}`);
}

/** The start menu and the start of a flight, of one build or two in turns: the median of the runs, in seconds. */
async function menu(browser: Browser, urls: Record<string, string>, presets: string[]) {
  const [width, height] = args.size!.split('x').map(Number);
  for (const preset of presets) {
    const seen: Record<string, MenuTimes[]> = {};
    for (let i = 0; i < Number(args.runs); i++) {
      for (const [side, url] of Object.entries(urls)) {
        (seen[side] ??= []).push(await measureMenu(browser, url, { preset, throttle: Number(args.throttle), size: { width, height } }));
      }
    }
    console.log(`\n${preset}, CPU ${args.throttle}× slower: median of ${args.runs} runs, s`);
    console.log(line(['', 'preview', 'next one', 'to flying', 'its model', 'held', 'longest']));
    for (const [side, runs] of Object.entries(seen)) {
      console.log(line([side, ...(['preview', 'next', 'fly', 'model', 'held', 'longest'] as const).map((key) => (median(runs.map((r) => r[key])) / 1000).toFixed(2))]));
    }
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

const presets = args.preset?.split(',') ?? (args.against ? ['high'] : ['low', 'medium', 'high']);
const servers: { close(): Promise<void> }[] = [];
let browser: Browser | undefined;
let failed = false;
try {
  removeOldBuilds(builds);
  const refBuild = args.against ? buildRef(args.against) : undefined;
  const version = currentVersion(); // as the build stamps it
  const here = build(root, args.serve ? 'serve' : 'here');
  // Each copy of the repo has its own port to serve on (cadet-env-1: 4321), so the address stays as it was.
  const { url, server } = await serve(here, args.serve ? 4320 + Number(/\d+$/.exec(thisCopy().copy)?.[0] ?? 9) : 4318, args.serve ? '0.0.0.0' : undefined);
  servers.push(server);
  if (args.serve) {
    console.log('\nOpen this in the device\'s browser (same Wi-Fi) and tap Start:\n');
    const urls = (server.resolvedUrls?.network ?? []).map((lan) => `${lan}${args.map === 'kbos' ? 'boston' : 'b'}`);
    for (const lan of urls) console.log(`    ${lan}`);
    announce(urls, version);
    showServers();
    console.log('\nIt says when it is done; then: pnpm bench --results. Ctrl+C stops this.');
    await new Promise(() => {});
  }
  browser = await launch(args.software);
  const other = refBuild ? await serve(refBuild, 4319) : undefined;
  if (other) servers.push(other.server);
  if (args.menu) await menu(browser, other ? { before: other.url, after: url } : { now: url }, presets);
  else if (other) await compare(browser, other.url, url, presets);
  else {
    const reports: Reports = {};
    for (const preset of presets) showTimes(reports[preset] = await measure(browser, url, preset, join(perf, 'shots', 'last')));
    mkdirSync(perf, { recursive: true });
    writeFileSync(join(perf, 'last.json'), `${JSON.stringify(reports, null, 1)}\n`);
    keep(reports);
    console.log('');
    if (args.map) console.log('Not checked against the baseline, which is of the usual map.');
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
