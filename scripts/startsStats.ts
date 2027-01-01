// What `pnpm devices starts` (apps/web/e2e/starts.ts) makes of what it saw: the times of each start, the table of them,
// the order of two builds, and which device a short name means.
import { median } from '../apps/web/e2e/table.ts';

/** What the page keeps of a start: each frame's time, and in the headset also its WebGL draw calls. */
export interface Seen {
  frames: number[];
  xr: [at: number, draws: number][];
  /** fly: the click; flying: the menu gone; flight: the loading screen gone. */
  marks: { fly?: number; flying?: number; flight?: number };
  /** --lost: pictures of the headset that kept their depth, and when the others were, ms. */
  whole: number;
  lost: number[];
  errors: string[];
}
/** How one went into VR: by the choice after Fly, or from the flight on the screen. */
export type Vr = 'menu' | 'flight';
export interface Times {
  /** s after Fly: until the headset first showed the world (VR from the menu), and until the loading screen was gone. */
  scene?: number; flight?: number;
  fps: number; over50: number; late: number; longest: number;
}
export interface Start { build: string; times?: Times; stale?: number; lost?: number; errors: string[]; failed?: string }

/** A picture with more draw calls than this shows the world, not the loading board. */
export const SCENE_DRAWS = 20;

/** Of the frames in the `ms` from `from`: how many a second, the long ones, and those missed at the screen's own rate (the usual frame). */
export function framesIn(times: number[], from: number, ms: number) {
  const list = times.filter((t) => t >= from && t <= from + ms), gaps = list.slice(1).map((t, i) => t - list[i]);
  const usual = median(gaps);
  return {
    fps: gaps.length ? Math.round(10_000 * gaps.length / (list[list.length - 1] - list[0])) / 10 : 0,
    over50: gaps.filter((g) => g > 50).length,
    late: usual ? gaps.reduce((sum, g) => sum + Math.max(0, Math.round(g / usual) - 1), 0) : 0,
    longest: Math.round(Math.max(0, ...gaps)),
  };
}

/** The moment the flight is first seen, from which its first seconds count: ms of the page's clock; undefined: never. */
export function seenFrom({ marks, xr }: Seen, vr?: Vr): number | undefined {
  if (vr === 'menu') return xr.find(([, draws]) => draws > SCENE_DRAWS)?.[0];
  return vr ? xr[0]?.[0] : marks.flight;
}

export function timesOf(seen: Seen, seconds: number, vr?: Vr): Times {
  const { marks: { fly, flight }, frames, xr } = seen;
  const after = (at?: number) => at === undefined || fly === undefined ? undefined : Math.round((at - fly) / 10) / 100;
  const from = seenFrom(seen, vr);
  return { scene: vr === 'menu' ? after(from) : undefined, flight: after(flight), ...framesIn(vr ? xr.map(([at]) => at) : frames, from ?? Infinity, seconds * 1000) };
}

/** A console's message about the graphics: WebGL's own errors, and a lost context. */
export const graphicsError = (text: string) => /GL_INVALID|GL ERROR|WebGL: |WebGL warning|context[ -]?lost|CONTEXT_LOST|shader.*(error|fail)/i.test(text);

/** The builds in the order of the runs: the other way round every second time, as the second runs on a warmer device. */
export const inTurns = <T>(builds: readonly T[], runs: number) => Array.from({ length: runs }, (_, i) => (i % 2 ? [...builds].reverse() : builds)).flat();

export interface Device { serial: string; state: string; model: string }
export const devicesOf = (listed: string): Device[] => listed.split('\n').slice(1).flatMap((line) => {
  const [serial, state] = line.trim().split(/\s+/);
  return state ? [{ serial, state, model: /\bmodel:(\S+)/.exec(line)?.[1] ?? '' }] : [];
});
const MODELS: Record<string, RegExp> = { s21: /^SM_G99/, kpad: /^kPad/, quest: /^Quest/, blackview: /^BV/ };
export const DEVICE_NAMES = Object.keys(MODELS);
export const isWifi = (serial: string) => /^[\d.]+:\d+$/.test(serial);
/** The serial of a device by its short name or serial: by cable before Wi-Fi, as a lock by cable holds both names. */
export function pickDevice(name: string, devices: Device[]): string | undefined {
  const model = MODELS[name.toLowerCase()];
  return devices.filter((d) => d.state === 'device' && (d.serial === name || model?.test(d.model)))
    .sort((a, b) => Number(isWifi(a.serial)) - Number(isWifi(b.serial)))[0]?.serial;
}

const spread = (values: (number | undefined)[]) => {
  const known = values.filter((v): v is number => v !== undefined);
  if (!known.length) return '-';
  const one = (v: number) => v.toFixed(1);
  return known.length === 1 ? one(known[0]) : `${one(median(known))} (${one(Math.min(...known))}-${one(Math.max(...known))})`;
};

/** A row a build: medians, and for the two times least to most. */
export function table(starts: Start[], builds: string[], { vr, lost }: { vr?: Vr; lost?: boolean }): string[] {
  const lostIn = (good: Start[]) => {
    const pictures = good.reduce((sum, s) => sum + (s.lost ?? 0), 0);
    return pictures ? `${pictures} in ${good.filter((s) => s.lost).length} starts` : '0';
  };
  const menu = vr === 'menu';
  const head = ['build', 'starts', ...(menu ? ['Fly→scene s'] : []), 'Fly→flight s', 'fps', '>50 ms', 'late', 'longest ms', ...(vr ? ['stale'] : []), ...(lost ? ['lost pictures'] : []), 'errors'];
  const rows = builds.map((build) => {
    const all = starts.filter((s) => s.build === build), good = all.flatMap((s) => (s.times && !s.failed ? [{ ...s, times: s.times }] : []));
    const mid = (values: number[]) => (values.length ? String(median(values)) : '-');
    return [
      build, `${good.length}/${all.length}`, ...(menu ? [spread(good.map((s) => s.times.scene))] : []), spread(good.map((s) => s.times.flight)),
      mid(good.map((s) => s.times.fps)), mid(good.map((s) => s.times.over50)), mid(good.map((s) => s.times.late)), mid(good.map((s) => s.times.longest)),
      ...(vr ? [mid(good.flatMap((s) => s.stale ?? []))] : []),
      ...(lost ? [lostIn(good)] : []),
      String(all.reduce((sum, s) => sum + s.errors.length, 0)),
    ];
  });
  const widths = head.map((_, i) => Math.max(...[head, ...rows].map((row) => row[i].length)));
  return [head, ...rows].map((row) => row.map((cell, i) => (i ? cell.padStart(widths[i]) : cell.padEnd(widths[i]))).join('  '));
}
