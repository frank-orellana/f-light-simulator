// What phones and headsets measured (pnpm bench --results; src/dev/benchRunner.ts sends it,
// vite.config.ts keeps it in .perf): the latest time each device was measured.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BenchReport } from '../src/dev/bench.ts';
import { perf } from './game.ts';
import { line, median } from './table.ts';

/** A preset, as benchRunner.ts sends it; error in place of the report if it failed. */
type Sent = BenchReport & { session?: string; name: string; screen: 'full' | 'window'; refresh: number; awake: boolean; error?: string };

/** device: only those whose name or browser has this in it. details: what to look into a problem with. */
export function showResults(device: string | undefined, details: boolean) {
  const files = existsSync(perf) ? readdirSync(perf).filter((name) => /^\d{4}-.*\.json$/.test(name)).sort() : [];
  const sent = files.map((file) => JSON.parse(readFileSync(join(perf, file), 'utf8')) as Sent);
  const old = sent.filter((one) => !one.session).length;
  const sessions = new Map<string, Sent[]>();
  for (const one of sent) if (one.session) sessions.set(`${one.session} ${one.name}`, [...sessions.get(`${one.session} ${one.name}`) ?? [], one]);
  const latest = new Map<string, Sent[]>();
  for (const all of sessions.values()) {
    const known = all.find((one) => one.browser) ?? all[0];
    const who = known.name || `${known.browser}, ${known.gpu}, ${known.device?.screen.join('×')}`;
    if (!device || `${who} ${known.browser}`.toLowerCase().includes(device.toLowerCase())) latest.set(who, all);
  }
  if (!latest.size) console.log('No device has run it yet: pnpm bench --serve');
  for (const [who, all] of latest) showDevice(who, all, details);
  if (old) console.log(`\n${old} files of the benchmark's first version are not shown: docs/PERFORMANCE.md, Measured so far.`);
  showHitches();
}

function showDevice(who: string, all: Sent[], details: boolean) {
  const known = all.find((one) => one.device);
  console.log(`\n# ${who}, ${all[0].session!.slice(0, 10)}`);
  if (known) {
    const d = known.device;
    console.log(`${known.browser}, ${known.gpu}, ${d.cores} cores, ${d.memory ?? '?'} GB, screen ${d.screen.join('×')} at ${d.pixelRatio}, ${Math.round(1000 / known.refresh)} Hz, ${known.version}`);
  }
  if (all.some((one) => !one.awake)) console.log('! The browser did not keep the screen on.');
  for (const one of all) {
    console.log(`\n${one.screen === 'full' ? 'Full screen' : 'Window'}, ${one.preset}${one.error ? `: FAILED, ${one.error}` : `, ${one.width}×${one.height}, up in ${(one.loaded / 1000).toFixed(0)} s`}`);
    if (one.error) continue;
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
        (f.heapMB ?? 0) < -1 && `${-f.heapMB!} MB of garbage cleared`].filter(Boolean).join(', ');
      console.log(`    ${name.padEnd(14)} frame ${String(f.frame).padStart(3)}: ${f.ms} ms, script ${f.cpu}${made ? `; ${made}` : ''}`);
    }
  }
}

function showHitches() {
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
