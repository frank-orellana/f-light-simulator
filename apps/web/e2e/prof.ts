// Where a frame goes, when pnpm bench says it costs more: for one scene of the benchmark
// (pnpm prof ground), the functions that take the script's time and that make garbage, the
// textures by size, and the meshes drawn and looked through.
// Options: --preset, --aircraft, --season, --seconds 6, --top 25.
import { parseArgs } from 'node:util';
import type { CDPSession } from 'playwright';
import { help } from '../../../scripts/help.ts';
import { devServer, launch, openGame } from './game.ts';

help(import.meta.url);

const { values: args, positionals: [scene = 'chase'] } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    preset: { type: 'string', default: 'high' }, aircraft: { type: 'string', default: 'tourer' },
    season: { type: 'string', default: 'summer' }, seconds: { type: 'string', default: '6' }, top: { type: 'string', default: '25' },
  },
});
const top = Number(args.top), ms = Number(args.seconds) * 1000;

interface Call { functionName: string; url: string; lineNumber: number }
const nameOf = ({ functionName, url, lineNumber }: Call) => {
  const file = url.replace(/\?.*/, '').replace(/^.*\/(node_modules\/|packages\/|src\/)/, '');
  return `${functionName || '(anonymous)'}${file ? `  ${file}:${lineNumber + 1}` : ''}`;
};

/** Lists the functions by their own share, and by their share with what they call. */
function show(title: string, unit: string, per: number, own: Map<string, number>, withCalls: Map<string, number>) {
  const list = (from: Map<string, number>) => [...from].sort((a, b) => b[1] - a[1]).slice(0, top);
  const line = ([name, value]: [string, number]) => `  ${(value / per).toFixed(2).padStart(8)}  ${name}`;
  console.log(`\n## ${title}: in the function itself, ${unit} a frame\n${list(own).map(line).join('\n')}`);
  console.log(`\n## ${title}: with what it calls, ${unit} a frame\n${list(withCalls).map(line).join('\n')}`);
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

async function cpu(cdp: CDPSession, wait: () => Promise<number>) {
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  const frames = await wait();
  const { profile } = await cdp.send('Profiler.stop');
  const time = new Map<number, number>();
  profile.samples?.forEach((id, i) => time.set(id, (time.get(id) ?? 0) + (profile.timeDeltas?.[i] ?? 0) / 1000));
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const { own, withCalls } = total(profile.nodes[0], (n) => n.callFrame, (n) => (/^\((idle|program|root)\)$/.test(n.callFrame.functionName) ? 0 : time.get(n.id) ?? 0),
    (n) => (n.children ?? []).map((id) => nodes.get(id)!));
  show('Script', 'ms', frames, own, withCalls);
}

async function garbage(cdp: CDPSession, wait: () => Promise<number>) {
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  const frames = await wait();
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const { own, withCalls } = total(profile.head, (n) => n.callFrame, (n) => n.selfSize / 1024, (n) => n.children);
  show('Garbage', 'KB', frames, own, withCalls);
}

const server = await devServer();
const browser = await launch();
try {
  const { page, names, call } = await openGame(browser, server.url, { preset: args.preset, aircraft: args.aircraft, season: args.season });
  if (!names.includes(scene)) throw new Error(`No scene ${scene}; there are ${names.join(', ')}`);
  await call('show', scene);
  const frame = () => page.evaluate<number>('globalThis.__bench.scene().getFrameId()');
  /** Lets the game run; how many frames it drew. */
  const wait = async () => {
    const from = await frame();
    await page.waitForTimeout(ms);
    return await frame() - from;
  };
  console.log(`# ${scene}, ${args.preset}, ${args.aircraft} (dev server, this computer's speed)`);
  const cdp = await page.context().newCDPSession(page);
  await cpu(cdp, wait);
  await garbage(cdp, wait);
  console.log(await page.evaluate<string>(`(() => {
    const scene = __bench.scene(), textures = scene.getEngine().getLoadedTexturesCache();
    const size = (t) => t.width * t.height * Math.max(1, t.depth || 1);
    const kinds = {}, kind = (m) => m.name.replace(/@.*/, '').replace(/[-\\d.,]+/g, '#');
    const candidates = scene.getActiveMeshCandidates(), active = scene.getActiveMeshes();
    const group = (mesh) => kinds[kind(mesh)] ??= { looked: 0, drawn: 0, disabled: 0, hidden: 0 };
    // Check whether filtering hidden pools or tiles earlier could shrink the scan.
    for (let i = 0; i < candidates.length; i++) {
      const mesh = candidates.data[i], k = group(mesh);
      k.looked++;
      if (!mesh.isEnabled()) k.disabled++;
      else if (!mesh.isVisible) k.hidden++;
    }
    for (let i = 0; i < active.length; i++) group(active.data[i]).drawn++;
    const skipped = (k) => k.disabled || k.hidden ? ' (disabled ' + k.disabled + ', enabled but invisible ' + k.hidden + ')' : '';
    return '\\n## Textures, the largest\\n' + textures.sort((a, b) => size(b) - size(a)).slice(0, ${top})
      .map((t) => '  ' + (t.width + '×' + t.height).padEnd(12) + (t.generateMipMaps ? 'mipmaps  ' : '         ') + (t.label || t.url || '(drawn by the game)').slice(0, 90)).join('\\n')
      + '\\n\\n## Meshes: drawn by the last camera / looked through (' + active.length + ' / ' + candidates.length + ', ' + scene.meshes.length + ' in the scene)\\n'
      + Object.entries(kinds).sort((a, b) => b[1].looked - a[1].looked).slice(0, ${top})
        .map(([name, k]) => '  ' + (k.drawn + ' / ' + k.looked).padEnd(12) + name + skipped(k)).join('\\n');
  })()`));
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
process.exit();
