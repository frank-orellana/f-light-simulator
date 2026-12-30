// What ran in a page's long frames, for pnpm bench --first --why: a browser's profile of the script, as samples on the page's own
// clock, and the WebGL calls each frame made.
import type { Page } from 'playwright';

/** What the page's script was doing at a time (ms since the page was opened), from the outermost function in. */
export interface Sample { at: number; ms: number; stack: string[] }

const fileOf = (url: string) => url.replace(/[?#].*/, '').replace(/^.*\//, '');

/** Starts Chromium's profiler; the function returned stops it. */
export async function chromiumSamples(page: Page): Promise<() => Promise<Sample[]>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable', { timeDomain: 'timeTicks' });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await cdp.send('Profiler.start');
  return async () => {
    const { profile } = await cdp.send('Profiler.stop');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const opened = metrics.find((m) => m.name === 'NavigationStart')!.value * 1000;
    const nodes = new Map(profile.nodes.map((n) => [n.id, n])), parents = new Map<number, number>();
    for (const n of profile.nodes) for (const child of n.children ?? []) parents.set(child, n.id);
    const stacks = new Map<number, string[]>();
    const stackOf = (id: number): string[] => {
      let stack = stacks.get(id);
      if (stack) return stack;
      const { functionName, url } = nodes.get(id)!.callFrame, parent = parents.get(id);
      const name = `${functionName || '(anonymous)'}${url ? ` ${fileOf(url)}` : ''}`;
      stacks.set(id, stack = parent === undefined ? [] : [...stackOf(parent), name]);
      return stack;
    };
    let at = profile.startTime / 1000 - opened;
    return profile.samples!.map((id, i) => {
      const ms = profile.timeDeltas![i] / 1000;
      return { at: at += ms, ms, stack: stackOf(id) };
    }).filter(({ stack }) => stack[0] !== '(idle)');
  };
}

type Schema = Record<string, number>;
interface GeckoThread {
  name: string; stringTable: string[];
  samples: { schema: Schema; data: (number | null)[][] }; stackTable: { schema: Schema; data: (number | null)[][] };
  frameTable: { schema: Schema; data: number[][] };
}
interface GeckoProcess { meta: { startTime: number; interval: number }; threads: GeckoThread[]; processes: GeckoProcess[] }

/** The samples of the page's own process, from what Firefox writes when it closes (MOZ_PROFILER_SHUTDOWN). origin: performance.timeOrigin. */
export function geckoSamples(profile: GeckoProcess, url: string, origin: number): Sample[] {
  const all = (p: GeckoProcess): GeckoProcess[] => [p, ...p.processes.flatMap(all)];
  for (const { meta, threads } of all(profile)) {
    const main = threads.find((t) => t.name === 'GeckoMain' && t.frameTable.data.some((f) => t.stringTable[f[t.frameTable.schema.location]].includes(`(${url}`)));
    if (!main) continue;
    const { samples, stackTable, frameTable, stringTable } = main, stacks = new Map<number, string[]>();
    const stackOf = (id: number): string[] => {
      let stack = stacks.get(id);
      if (stack) return stack;
      const row = stackTable.data[id], prefix = row[stackTable.schema.prefix];
      const said = stringTable[frameTable.data[row[stackTable.schema.frame]!][frameTable.schema.location]];
      const [, name, from] = /^(.*?) \((.*?)(?::\d+)*\)(?:\[\d+\])?$/.exec(said) ?? [undefined, said, ''];
      const under = prefix === null ? [] : stackOf(prefix);
      // Firefox's own code has only addresses: its work is under the script that asked for it.
      stacks.set(id, stack = /^0x|^\(root\)$|XRE/.test(name) ? under : [...under, `${name}${from ? ` ${fileOf(from)}` : ''}`]);
      return stack;
    };
    const { stack, time } = samples.schema;
    let last = NaN;
    return samples.data.filter((row) => row[stack] !== null).map((row) => {
      const at = row[time]! + meta.startTime - origin, ms = Math.min(at - last || meta.interval, 5 * meta.interval);
      last = at;
      return { at, ms, stack: stackOf(row[stack]!) };
    });
  }
  throw new Error('No process of the page in Firefox\'s profile.');
}

const round = (v: number) => Math.round(v * 10) / 10;

/** Down the calls that took most of the frame, until they part; then what the time went to in the end. */
function reason(samples: Sample[]) {
  const whole = samples.reduce((sum, s) => sum + s.ms, 0), path: string[] = [];
  const most = (list: Sample[], key: (s: Sample) => string | undefined) => {
    const sums = new Map<string, number>();
    for (const s of list) {
      const name = key(s);
      if (name) sums.set(name, (sums.get(name) ?? 0) + s.ms);
    }
    return [...sums].sort((a, b) => b[1] - a[1]);
  };
  let inside = samples;
  for (let depth = 0; ; depth++) {
    const [first] = most(inside, (s) => s.stack[depth]);
    if (!first || first[1] < whole * 0.5) break;
    path.push(first[0]);
    inside = inside.filter((s) => s.stack[depth] === first[0]);
  }
  return { whole, path, parts: most(inside, (s) => s.stack[path.length]).slice(0, 5), ends: most(samples, (s) => s.stack.at(-1)).slice(0, 5) };
}

/** The longest frames, each with what ran in it. */
export function explain(frames: { at: number; ms: number }[], from: number, samples: Sample[], calls: { at: number; what: Record<string, [number, number]> }[], most = 14) {
  const list = (rows: [string, number][]) => rows.filter(([, ms]) => ms >= 1).map(([name, ms]) => `${name} ${round(ms)}`).join(', ');
  return [...frames].sort((a, b) => b.ms - a.ms).slice(0, most).filter((f) => f.ms > 19).sort((a, b) => a.at - b.at).map(({ at, ms }) => {
    const { whole, path, parts, ends } = reason(samples.filter((s) => s.at > at && s.at <= at + ms));
    const gl = Object.entries(calls.find((c) => c.at > at)?.what ?? {}).filter(([, [, took]]) => took >= 1).sort((a, b) => b[1][1] - a[1][1]).slice(0, 5);
    return `  ${String(Math.round(at - from)).padStart(6)}  ${Math.round(ms)} ms, script ${Math.round(whole)}: ${path.slice(-7).join(' > ')}\n${' '.repeat(10)}of it: ${list(parts)}\n${' '.repeat(10)}in the end: ${list(ends)}`
      + (gl.length ? `\n${' '.repeat(10)}WebGL: ${gl.map(([name, [count, took]]) => `${name} ×${count} ${round(took)}`).join(', ')}` : '');
  }).join('\n');
}
