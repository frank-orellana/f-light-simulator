import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Page } from 'playwright';
import type { Engine } from '@babylonjs/core/Engines/engine';

interface Frame { index: number; begin: number; end: number; draws: number; triangles: number }
interface TraceWindow extends Window {
  startTrace(): Promise<void>;
  __bench: { scene(): { getEngine(): Engine; getActiveIndices(): number }; follow(): Promise<number> };
}

export async function traceFlight(page: Page, serial: string, start: number) {
  let recording: Promise<string> | undefined;
  await page.exposeFunction('startTrace', () => {
    recording = promisify(execFile)('adb', ['-s', serial, 'shell',
      "atrace -t 5 -b 4096 sched | grep -E 'realtime_ts=|CrRendererMain|CrGpuMain|VizCompositorTh|entries-in-buffer'"],
      { maxBuffer: 32 * 1024 ** 2, timeout: 120000 }).then(result => result.stdout);
    recording.catch(() => {}); // propagate after the path finishes, even on a slow phone
  });
  const frames = await page.evaluate(async start => {
    const target = window as unknown as TraceWindow;
    const engine = target.__bench.scene().getEngine();
    const now = () => performance.timeOrigin + performance.now();
    const frames: Frame[] = [];
    const before = engine.onBeginFrameObservable.add(() => {
      frames.push({ index: frames.length + 1, begin: now(), end: 0, draws: 0, triangles: 0 });
      if (frames.length === start) void target.startTrace();
    });
    const after = engine.onEndFrameObservable.add(() => {
      const frame = frames[frames.length - 1];
      frame.end = now();
      frame.draws = engine._drawCalls.current;
      frame.triangles = target.__bench.scene().getActiveIndices() / 3;
    });
    await target.__bench.follow();
    engine.onBeginFrameObservable.remove(before);
    engine.onEndFrameObservable.remove(after);
    return frames;
  }, start);
  if (!recording) throw new Error('Trace did not start');
  const lines = (await recording).split('\n');
  const buffer = lines.find(line => line.includes('entries-in-buffer'))?.trim();
  const totals = buffer?.match(/(\d+)\/(\d+)/);
  if (totals && totals[1] !== totals[2]) throw new Error('Android scheduler buffer overflow. Retry when the device is quieter.');
  const sync = lines.find(line => line.includes('realtime_ts='))?.match(/(\d+\.\d+): tracing_mark_write: .*realtime_ts=(\d+)/);
  if (!sync) throw new Error('Missing atrace clock sync. Check Android tracing support and buffer size.');
  // Convert kernel seconds to the device wall clock used by performance.timeOrigin.
  const offset = Number(sync[2]) - Number(sync[1]) * 1000;
  const events: { at: number; thread: string; tid: number; state: 'ready' | 'running' | 'sleep' }[] = [];
  for (const line of lines) {
    const time = line.match(/(\d+\.\d+): sched_(switch|wakeup):/);
    if (!time) continue;
    const at = Number(time[1]) * 1000 + offset;
    for (const m of line.matchAll(/(prev_|next_)?comm=(CrRendererMain|CrGpuMain|VizCompositorTh) (?:prev_|next_)?pid=(\d+)/g)) {
      const state = !m[1] ? 'ready' : m[1] === 'next_' ? 'running' : /prev_state=R/.test(line) ? 'ready' : 'sleep';
      events.push({ at, thread: m[2], tid: Number(m[3]), state });
    }
  }
  return { frames, events, buffer };
}

// Count only intervals bracketed by scheduler events. The first and last partial
// intervals on each thread are unknown. A runnable task is waiting for a CPU.
export function summarize({ frames, events }: Awaited<ReturnType<typeof traceFlight>>) {
  const threads = new Map<number, typeof events>();
  for (const event of events) {
    if (!threads.has(event.tid)) threads.set(event.tid, []);
    threads.get(event.tid)!.push(event);
  }
  function duration(list: typeof events, from: number, to: number) {
    const ms = { running: 0, ready: 0, sleep: 0 };
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      if (prev.at >= to) break;
      const dt = Math.min(to, list[i].at) - Math.max(from, prev.at);
      if (dt > 0) ms[prev.state] += dt;
    }
    return ms;
  }
  const main = [...threads.values()].filter(list => list[0].thread === 'CrRendererMain')
    .sort((a, b) => duration(b, 0, Infinity).running - duration(a, 0, Infinity).running)[0];
  if (!main?.length) throw new Error('No CrRendererMain scheduler events');
  const samples = frames.slice(1).flatMap((frame, i) => {
    const from = frames[i].end, to = frame.begin;
    if (from < main[0].at || frame.end > main.at(-1)!.at) return [];
    return [{ frame: frame.index, draws: frame.draws, triangles: frame.triangles, interval: frame.end - from, draw: frame.end - to, gap: to - from,
      ...duration(main, from, to), drawCPU: duration(main, to, frame.end).running }];
  });
  if (!samples.length) throw new Error('No complete frames in trace window');
  const rows = [...threads.values()].map(list => ({ name: list[0].thread, tid: list[0].tid,
    ...duration(list, main[0].at, main.at(-1)!.at) }));
  return { renderer: main[0].tid, rows, samples };
}
