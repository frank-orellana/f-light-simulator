// What phones, headsets and other computers measured (src/dev/benchRunner.ts sends it, perfStore.ts
// keeps it for every copy of the repo): the latest time of each (pnpm bench --results), or a line for
// each run kept (--history).
import { existsSync, readFileSync } from 'node:fs';
import type { BenchReport, BenchResult } from '../src/dev/bench.ts';
import { describeVersion, hitchesFile, perfDir, readResults, servers, type From } from './perfStore.ts';
import { line, median } from './table.ts';

/** A preset, as benchRunner.ts sends it; error in place of the report if it failed. screen bench: pnpm bench on a computer; vr: in immersive VR (vr.ts). */
type Sent = BenchReport & { session?: string; name: string; screen: 'full' | 'window' | 'bench' | 'vr'; refresh: number; awake: boolean; error?: string; from?: From };
const SCREENS = { full: 'Full screen', window: 'Window', bench: 'pnpm bench, CPU 4× slower', vr: 'VR' };

const whoIs = (one: Sent) => one.name || `${one.browser}, ${one.gpu}, ${one.device?.screen.join('×')}`;
const matches = (one: Sent, device?: string, commit?: string) =>
  (!device || `${whoIs(one)} ${one.browser}`.toLowerCase().includes(device.toLowerCase())) && (!commit || sameCommit(one.version, commit));
/** A run with ?map= is of other scenery, so it is never listed with the others. */
const mapOf = (one: Sent) => one.map ? `, map ${one.map}` : '';
/** Nor one of the computer's own, or in VR, with a browser's. */
const apart = (one: Sent) => ({ bench: ', pnpm bench', vr: ', VR' } as Record<string, string>)[one.screen] ?? '';
/** Either may be the shorter. */
function sameCommit(version: string | undefined, commit: string) {
  const { sha } = describeVersion(version);
  return sha.startsWith(commit) || commit.startsWith(sha);
}
/** Measured in full screen, but the browser kept its bars: fewer pixels than the player gets, so it looks faster. */
const notWhole = (one: Sent) => one.screen === 'full' && !!one.device
  && one.device.window[0] * one.device.window[1] < 0.9 * one.device.screen[0] * one.device.screen[1];
function versionText(version?: string, from?: From) {
  const { sha, dirty, age, subject } = describeVersion(version);
  return `${sha}${dirty ? ' with changes not committed' : ''} (${age})${subject ? ` "${subject}"` : ''}${from ? `, from ${from.copy}${from.branch ? ` on ${from.branch}` : ''}${from.note ? `: ${from.note}` : ''}` : ''}`;
}

/** The benchmark servers of every copy: which commit each serves, so a device opens the right one. */
export function showServers() {
  const all = servers();
  if (all.length) console.log('\nBenchmark servers running now:');
  for (const one of all) console.log(`  ${one.urls[0] ?? '?'}  since ${one.since.slice(0, 16).replace('T', ' ')} UTC, process ${one.pid}\n    ${versionText(one.version, one.from)}`);
  return all.length;
}

export interface Which { device?: string; commit?: string; presets?: string[]; scenes?: string[]; jobs?: string[] }
/** A line for each run kept (jobs: only those of these jobs of the station), oldest first, so a change can be compared with what others measured. */
export function showHistory({ device, commit, presets, scenes, jobs }: Which) {
  const groups = new Map<string, string[]>(), heads = new Map<string, string[]>();
  let bars = false;
  for (const one of readResults<Sent>()) {
    if (!matches(one, device, commit) || (presets && !presets.includes(one.preset)) || (jobs && !jobs.some((id) => one.session?.endsWith(` ${id}`)))) continue;
    const { sha, dirty, age } = describeVersion(one.version);
    const chosen = Object.entries(one.scenes ?? {}).filter(([name]) => !scenes || scenes.includes(name));
    if (!chosen.length && !one.error) continue;
    const fps = (r: BenchResult) => r.headset?.fps ?? r.fps;
    const worst = chosen.reduce((a, b) => (b && (!a || fps(b[1]) < fps(a[1])) ? b : a), chosen[0]);
    const all = (of: (r: BenchResult) => number) => median(chosen.map(([, r]) => of(r)));
    bars ||= notWhole(one);
    const cells = one.error ? [`FAILED: ${one.error}`] : [
      `${one.width}×${one.height}${notWhole(one) ? '!' : ''}`, chosen.length, all(fps), fps(worst[1]), worst[0],
      ...(one.screen === 'vr' ? (['stale', 'app', 'gpuMHz'] as const).map((key) => all((r) => r.headset?.[key] ?? 0)) : [all((r) => r.work?.all ?? 0)]), all((r) => r.draws), all((r) => r.triangles)];
    const key = `${whoIs(one)}, ${SCREENS[one.screen] ?? one.screen}, ${one.preset}${mapOf(one)}`;
    heads.set(key, ['', 'pixels', 'scenes', 'fps', 'worst', 'in', ...(one.screen === 'vr' ? ['stale/s', 'app ms', 'GPU MHz'] : ['work']), 'draws', 'k tris']);
    groups.set(key, [...groups.get(key) ?? [],
      `  ${(one.session ?? '').slice(0, 16).replace('T', ' ')}  ${(sha + (dirty ? '*' : '')).padEnd(10)}${line(['', ...cells]).slice(16)}   ${one.from?.copy ?? '?'}, ${age}${one.from?.note ? `: ${one.from.note}` : ''}`]);
  }
  if (!groups.size) console.log('No such run is kept.');
  for (const [key, rows] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`\n# ${key}\n  ${'measured (UTC)'.padEnd(18)}${'commit'.padEnd(10)}${line(heads.get(key)!).slice(16)}   by`);
    for (const row of rows) console.log(row);
  }
  console.log('\nfps, work, draws and k tris: the middle scene; compare runs of the same scenes and pixels (--only woods). *: with changes not committed.');
  if ([...heads.keys()].some((key) => key.includes(`, ${SCREENS.vr}, `))) console.log(VR_WORDS);
  if (bars) console.log('!: the browser kept its bars, so it drew less than the whole screen and looks faster than it is.');
}

const VR_WORDS = 'In VR: fps and stale/s (frames shown again, as the next one was late) from the headset; app ms: the GPU\'s time for a frame, at the clock it chose; draws and k tris: once for both eyes.';
/** What a headset measured in VR (vr.ts). */
export function showVr({ preset, map, width, height, scenes }: BenchReport) {
  console.log(`\nVR, ${preset}${map ? `, map ${map}` : ''}, ${width}×${height} an eye`);
  console.log(line(['', 'fps', 'stale/s', 'app ms', 'GPU MHz', 'GPU %', 'script', 'p95', 'ms p95', 'draws', 'k tris', '°C']));
  for (const [name, r] of Object.entries(scenes)) {
    const h = r.headset;
    console.log(line([name, h ? `${h.fps}/${h.target}` : r.fps, h?.stale ?? '-', h?.app ?? '-', h?.gpuMHz ?? '-', h?.gpu ?? '-', r.cpu.median, r.cpu.p95, r.interval.p95, r.draws, r.triangles, h?.hot ?? '-']));
    if (!r.settled) console.log(`! ${name}: still loading when it was measured.`);
  }
  console.log(VR_WORDS);
}

/** device: only those whose name or browser has this in it. details: what to look into a problem with. */
export function showResults(device: string | undefined, details: boolean, commit?: string) {
  const sessions = new Map<string, Sent[]>();
  for (const one of readResults<Sent>()) {
    const id = `${one.session} ${one.name} ${apart(one)}${mapOf(one)}`;
    if (one.session) sessions.set(id, [...sessions.get(id) ?? [], one]);
  }
  const latest = new Map<string, Sent[]>();
  for (const all of sessions.values()) {
    const known = all.find((one) => one.browser) ?? all[0];
    if (matches(known, device, commit)) latest.set(`${whoIs(known)}${apart(known)}${mapOf(known)}`, all);
  }
  if (!latest.size) console.log(device || commit ? 'No such run is kept.' : 'No device has run it yet: pnpm bench --serve');
  for (const [who, all] of latest) showDevice(who, all, details);
  showHitches();
  showServers();
  console.log(`\nEach device's latest run; all of them: pnpm bench --history. Kept in ${perfDir()}`);
}

function showDevice(who: string, all: Sent[], details: boolean) {
  const known = all.find((one) => one.device);
  console.log(`\n# ${who}, ${all[0].session!.slice(0, 10)}`);
  if (known) {
    const d = known.device;
    console.log(`${known.browser}, ${known.gpu}, ${d.cores} cores, ${d.memory ?? '?'} GB, screen ${d.screen.join('×')} at ${d.pixelRatio}, ${known.refresh ? `${Math.round(1000 / known.refresh)} Hz` : 'no screen'}`);
  }
  console.log(`Commit ${versionText(all[0].version, all[0].from)}`);
  if (all.some((one) => one.awake === false)) console.log('! The browser did not keep the screen on.');
  for (const one of all) {
    if (one.screen === 'vr') {
      showVr(one);
      for (const error of new Set(one.errors)) console.log(`! Error: ${error}`);
      continue;
    }
    console.log(`\n${SCREENS[one.screen] ?? one.screen}, ${one.preset}${one.error ? `: FAILED, ${one.error}` : `, ${one.width}×${one.height}, up in ${(one.loaded / 1000).toFixed(0)} s`}`);
    if (one.error) continue;
    if (notWhole(one)) console.log('! The browser kept its bars: fewer pixels than the whole screen, so it looks faster than it is.');
    console.log(line(['', 'fps', 'ms p95', 'ms max', 'cpu', 'work', 'script', 'pixels', 'draws', 'k tris', 'trees', 'buildings', 'ground']));
    for (const [name, r] of Object.entries(one.scenes)) {
      const { work, layers } = r;
      console.log(line([
        name, r.fps, r.interval.p95, r.interval.max, r.cpu.median, work?.all ?? '-', work?.script ?? '-',
        work ? (work.all - work.fewPixels).toFixed(1) : '-', r.draws, r.triangles, ...(['trees', 'buildings', 'ground'].map((layer) => (layers ? layers[layer] ?? '?' : '-'))),
      ]));
    }
    const first = Object.values(one.scenes)[0]?.work?.all;
    if (first && one.again && one.again.all > first * 1.2) console.log(`! Slower at the end: the first scene's work went from ${first} to ${one.again.all} ms. Hot?`);
    for (const [name, r] of Object.entries(one.scenes)) {
      if (r.interrupted) console.log(`! ${name}: done again ${r.interrupted} times, the device slept or the page was away.${r.interval.max > 5000 ? ' The last is spoiled too.' : ''}`);
      if (!r.settled) console.log(`! ${name}: still loading when it was measured.`);
      if (r.width !== one.width || r.height !== one.height) console.log(`! ${name}: drawn at ${r.width}×${r.height}.`);
    }
    for (const error of new Set(one.errors)) console.log(`! Error: ${error}`);
    if (details) showDetails(one);
  }
}

function showDetails({ scenes, loading, started, loaded }: Sent) {
  console.log(`  Loading: game up at ${started} ms, first scene whole at ${loaded} ms; ${loading.files} files, ${loading.mb} MB, the last at ${loading.until} ms. The slowest:`);
  for (const f of loading.slowest.slice(0, 8)) console.log(`    ${String(f.ms).padStart(6)} ms from ${String(f.from).padStart(6)}, ${String(f.kb).padStart(6)} KB  ${f.name}`);
  console.log('  Long frames:');
  for (const [name, { long }] of Object.entries(scenes)) {
    for (const f of long?.slice(0, 4) ?? []) {
      const made = [f.shaders && `${f.shaders} shaders`, f.meshes > 0 && `${f.meshes} meshes`, f.textures > 0 && `${f.textures} textures`,
        (f.heapMB ?? 0) < -1 && `${-f.heapMB!} MB of garbage cleared`, f.names?.length && `(${f.names.join(', ')})`].filter(Boolean).join(', ');
      console.log(`    ${name.padEnd(14)} frame ${String(f.frame).padStart(3)}: ${f.ms} ms, script ${f.cpu}${made ? `; ${made}` : ''}`);
    }
  }
}

function showHitches() {
  const log = hitchesFile();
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
  console.log(`\nStutters while playing on the dev server (delete ${log} to start over)`);
  for (const [key, times] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${String(times.length).padStart(5)} × ${Math.round(median(times))} ms, at most ${Math.round(Math.max(...times))}   ${key}`);
  }
}
