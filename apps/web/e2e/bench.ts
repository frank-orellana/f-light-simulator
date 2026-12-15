// The performance benchmark and regression test (docs/PERFORMANCE.md): builds the game, flies
// the scenes of src/dev/bench.ts in headless Chromium on this computer's GPU and
//   pnpm bench                    checks what does not depend on the computer (draw calls,
//                                 triangles, shadow maps redrawn, texture memory) against
//                                 e2e/bench-baseline.json, and shows the times
//   pnpm bench --save             keeps these as the new baseline
//   pnpm bench --against main~3   builds that commit too, runs both in turns, and compares the
//                                 times and the pictures
//   pnpm bench --serve            serves the build on the LAN, for a phone or a headset
//   pnpm bench --results          shows what devices measured, and their stutters
// Options: --preset low,medium,high (all; with --against: high), --aircraft tourer,
// --throttle 4 (the CPU slowed this many times, nearer to a phone), --runs 3 (--against: of each),
// --only flight,ground (scenes), --season summer (a lower sun, longer shadows: winter).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Browser, Page } from 'playwright';
import { preview } from 'vite';
import type { BenchReport, BenchResult } from '../src/dev/bench.ts';
import { help } from '../../../scripts/help.ts';
import { launch, openGame, perf, root } from './game.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'), // pnpm passes its own -- on
  options: {
    save: { type: 'boolean' }, serve: { type: 'boolean' }, results: { type: 'boolean' }, against: { type: 'string' },
    preset: { type: 'string' }, aircraft: { type: 'string', default: 'tourer' }, only: { type: 'string' }, season: { type: 'string', default: 'summer' },
    throttle: { type: 'string', default: '4' }, runs: { type: 'string', default: '3' },
  },
});

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const baselineFile = join(root, 'e2e', 'bench-baseline.json');

type Reports = Record<string, BenchReport>; // by preset
/** The same in every run and on every computer, so a little more fails: over this share, and at least this much. */
const GATED = { draws: [0.01, 2], maxDraws: [0.01, 3], triangles: [0.01, 1], shadowDraws: [0, 1], textures: [0.01, 1] } as const;
type Gated = keyof typeof GATED;
type Baseline = Record<string, Record<string, Record<Gated, number>>>;

/** pnpm and npx are scripts on Windows: they need a shell, so nothing here comes from outside but the ref, checked first. */
const run = (cwd: string, command: string) => execFileSync(command, { cwd, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });

function build(web: string, name: string) {
  const outDir = join(perf, 'builds', name);
  console.log(`Building ${name}…`);
  run(web, `pnpm exec vite build --mode bench --logLevel error --emptyOutDir --outDir "${outDir}"`);
  return outDir;
}

/** Builds another commit, in a worktree of its own that is removed after. */
function buildRef(ref: string) {
  const sha = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { cwd: repo, encoding: 'utf8' }).trim();
  const tree = join(tmpdir(), `f-light-bench-${sha.slice(0, 12)}`);
  execFileSync('git', ['worktree', 'prune'], { cwd: repo });
  if (!existsSync(tree)) execFileSync('git', ['worktree', 'add', '--detach', tree, sha], { cwd: repo, stdio: 'ignore' });
  try {
    if (!existsSync(join(tree, 'apps/web/src/dev/bench.ts'))) throw new Error(`${ref} is from before the benchmark: it can't be compared.`);
    run(tree, 'pnpm install --prefer-offline --frozen-lockfile');
    return build(join(tree, 'apps/web'), sha.slice(0, 7));
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: repo });
  }
}

async function serve(outDir: string, port: number, host = '127.0.0.1') {
  const server = await preview({ root, logLevel: 'warn', build: { outDir }, preview: { port, host, strictPort: true } });
  return { url: `http://127.0.0.1:${port}/`, server };
}

/** One run of the scenes; shots: also takes a picture at the end of each, into this folder. */
async function measure(browser: Browser, url: string, preset: string, shots?: string): Promise<BenchReport> {
  const { page, names: all, call } = await openGame(browser, url, { preset, aircraft: args.aircraft!, season: args.season! });
  const cdp = await page.context().newCDPSession(page);
  try {
    const names = args.only ? args.only.split(',') : all;
    const wrong = names.filter((name) => !all.includes(name));
    if (wrong.length) throw new Error(`No scene ${wrong.join(', ')}; there are ${all.join(', ')}`);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(args.throttle) });
    const scenes: Record<string, BenchResult> = {};
    for (const name of names) {
      scenes[name] = await call<BenchResult>('run', name);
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

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const line = (cells: (string | number)[]) => cells.map((c, i) => (i ? String(c).padStart(11) : String(c).padEnd(17))).join('');

function showTimes(report: BenchReport) {
  console.log(`\n${report.preset}, ${report.aircraft}, CPU ${args.throttle}× slower, ${report.width}×${report.height}, ${report.gpu}`);
  console.log(`loaded in ${(report.loaded / 1000).toFixed(1)} s`);
  console.log(line(['ms', 'cpu', 'cpu p95', 'cpu max', 'sim', 'scenery', 'culling', 'gpu', 'draws', 'k tris', 'tex MB', 'KB/frame']));
  for (const [name, r] of Object.entries(report.scenes)) {
    console.log(line([name, r.cpu.median, r.cpu.p95, r.cpu.max, r.sim, r.scenery, r.culling, r.gpu ?? '-', r.draws, r.triangles, r.textures, r.garbage ?? '-']));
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
        ['cpu', (r) => r.cpu.median], ['cpu p95', (r) => r.cpu.p95], ['gpu', (r) => r.gpu ?? 0],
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

/** What phones and headsets sent (vite.config.ts, devPerf): the latest of each device and preset. */
function showResults() {
  const files = existsSync(perf) ? readdirSync(perf).filter((name) => /^\d{4}-.*\.json$/.test(name)).sort() : [];
  const latest = new Map<string, { file: string; report: BenchReport }>();
  for (const file of files) {
    const report: BenchReport = JSON.parse(readFileSync(join(perf, file), 'utf8'));
    latest.set(`${report.browser} ${report.gpu} ${report.preset}`, { file, report });
  }
  if (!latest.size) console.log('No device has run it yet: pnpm bench --serve');
  for (const { file, report } of latest.values()) {
    console.log(`\n${file.slice(0, 10)}  ${report.preset}, ${report.width}×${report.height}, ${report.browser}, ${report.gpu}, ${report.version}`);
    console.log(line(['', 'fps', 'ms p95', 'ms max', 'cpu', 'cpu p95', 'gpu', 'draws', 'k tris']));
    for (const [name, r] of Object.entries(report.scenes)) {
      console.log(line([name, r.fps, r.interval.p95, r.interval.max, r.cpu.median, r.cpu.p95, r.gpu ?? '-', r.draws, r.triangles]));
    }
  }
  const log = join(perf, 'hitches.jsonl');
  if (!existsSync(log)) return;
  interface Hitch { view: string; ms: number; cpu: number; shaders: number; meshes: number; textures: number }
  const groups = new Map<string, number[]>();
  for (const text of readFileSync(log, 'utf8').trim().split('\n')) {
    const { browser: device, hitches } = JSON.parse(text) as { browser: string; hitches: Hitch[] };
    for (const h of hitches) {
      const why = h.shaders ? 'shaders compiled' : h.meshes || h.textures ? 'meshes or textures made' : h.cpu > h.ms / 2 ? 'script' : 'GPU, garbage or the device';
      const key = `${device}, ${h.view}: ${why}`;
      groups.set(key, [...groups.get(key) ?? [], h.ms]);
    }
  }
  console.log('\nStutters while playing on the dev server (delete apps/web/.perf/hitches.jsonl to start over)');
  for (const [key, times] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${String(times.length).padStart(5)} × ${Math.round(median(times))} ms, at most ${Math.round(Math.max(...times))}   ${key}`);
  }
}

if (args.results) {
  showResults();
  process.exit();
}

const presets = args.preset?.split(',') ?? (args.against ? ['high'] : ['low', 'medium', 'high']);
const servers: { close(): Promise<void> }[] = [];
let browser: Browser | undefined;
let failed = false;
try {
  const refBuild = args.against ? buildRef(args.against) : undefined;
  const here = build(root, 'here');
  const { url, server } = await serve(here, 4318, args.serve ? '0.0.0.0' : undefined);
  servers.push(server);
  if (args.serve) {
    console.log('\nOpen this in the device\'s browser (same Wi-Fi) and leave it on screen about 6 minutes:\n');
    for (const lan of server.resolvedUrls?.network ?? []) console.log(`    ${lan}b`);
    console.log('\nIt says when it is done; then: pnpm bench --results. Ctrl+C stops this.');
    await new Promise(() => {});
  }
  browser = await launch();
  if (refBuild) {
    const other = await serve(refBuild, 4319);
    servers.push(other.server);
    await compare(browser, other.url, url, presets);
  } else {
    const reports: Reports = {};
    for (const preset of presets) showTimes(reports[preset] = await measure(browser, url, preset, join(perf, 'shots', 'last')));
    mkdirSync(perf, { recursive: true });
    writeFileSync(join(perf, 'last.json'), `${JSON.stringify(reports, null, 1)}\n`);
    console.log('');
    if (args.save) saveBaseline(reports);
    else failed = checkBaseline(reports);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  failed = true;
} finally {
  await browser?.close();
  for (const server of servers) await server.close();
}
process.exit(failed ? 1 : 0);
