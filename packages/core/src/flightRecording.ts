// A flight's last minutes, kept while flying so that a bug report can carry the flight that showed
// it: where the aircraft was, which way it faced, how fast, what the sticks did, when it crashed and
// where it was put back, and why there (FlightSession.putBack). Pure data: the app keeps the
// recorder, saves the file and says what was flown (meta); dev and preview builds play it again.
import type { Controls } from './input.ts';
import type { Vec3 } from './math.ts';
import type { Ghost } from './race/recording.ts';
import { GHOST_VERSION } from './race/recording.ts';
import type { FlightSession, PutBack } from './session.ts';

export const FLIGHT_RECORDING_FORMAT = 'f-light-flight';
export const FLIGHT_RECORDING_VERSION = 1;
/** Samples a second. */
export const RECORDING_RATE = 30;
/** Seconds kept by default: the last of them, older ones dropped. */
export const RECORDING_KEEP = 180;
/** Numbers a sample: t (s), position (3), orientation (4), velocity (3), roll, pitch, yaw, throttle. */
export const RECORDING_STRIDE = 15;

export type RecordingEvent =
  | { t: number; kind: 'crash'; at: number[]; speed: number }
  | { t: number; kind: 'putBack'; at: number[]; to: PutBack['to']; why: PutBack['why'] };

export interface FlightRecording {
  format: typeof FLIGHT_RECORDING_FORMAT;
  version: number;
  /** What was flown and how, as the app says: build, map, aircraft, view, settings. */
  meta: Record<string, string | number | boolean>;
  rate: number;
  /** Packed RECORDING_STRIDE numbers a sample, oldest first. */
  samples: number[];
  /** Crashes and put-backs within the samples' time. */
  events: RecordingEvent[];
}

/** What was kept since a moment, to be put away while flying (a page that dies cannot). flight: another number for each flight, as clocks start again. */
export interface FlightPiece { flight: number; samples: number[]; events: RecordingEvent[] }

/** Keeps the last `keep` seconds of a session's flight. Give it every frame; it samples at RECORDING_RATE. */
export class FlightRecorder {
  private samples: number[] = [];
  private events: RecordingEvent[] = [];
  private last = -Infinity;
  private crashed = false;
  private back: PutBack | undefined;
  private flight = 0;

  readonly keep: number;
  constructor(keep = RECORDING_KEEP) { this.keep = keep; }

  /** t: the flight's clock, s (paused time not counted). */
  sample(t: number, session: FlightSession, controls: Controls): void {
    if (t < this.last) this.clear(); // a clock going back is a new flight
    const s = session.aircraft.state;
    // A place that is no number (a fault itself) would make the whole file unreadable.
    if (!s.position.every(Number.isFinite) || !s.orientation.every(Number.isFinite) || !s.velocity.every(Number.isFinite)) return;
    if (s.crashed && !this.crashed) this.events.push({ t, kind: 'crash', at: [...s.position], speed: Math.hypot(...s.velocity) });
    this.crashed = s.crashed;
    const back = session.putBack;
    if (back && back !== this.back) this.events.push({ t, kind: 'putBack', at: [...back.at], to: back.to, why: back.why });
    this.back = back;
    if (t - this.last < 1 / RECORDING_RATE - 1e-6) return;
    this.last = t;
    this.samples.push(t, ...s.position, ...s.orientation, ...s.velocity, controls.roll, controls.pitch, controls.yaw, controls.throttle);
    const from = t - this.keep;
    let cut = 0;
    while (cut < this.samples.length && this.samples[cut] < from) cut += RECORDING_STRIDE;
    // Dropped in batches: a second's worth at a time, not one sample each frame.
    if (cut >= RECORDING_RATE * RECORDING_STRIDE) {
      this.samples.splice(0, cut);
      this.events = this.events.filter((e) => e.t >= from);
    }
  }

  /** What is kept, as a file's contents: numbers rounded to what tells the flight (mm, 1e-4). */
  recording(meta: FlightRecording['meta']): FlightRecording { return joinPieces([this.piece()], meta)!; }

  /** What came after `last`, the piece before; all that is kept without one, or when that was another flight's. */
  piece(last?: FlightPiece): FlightPiece {
    const s = this.samples, end = last?.flight === this.flight ? last.samples.at(-RECORDING_STRIDE) : undefined;
    let from = 0;
    if (end !== undefined) for (from = s.length; from > 0 && s[from - RECORDING_STRIDE] > end;) from -= RECORDING_STRIDE;
    return { flight: this.flight, samples: s.slice(from), events: this.events.filter((e) => e.t > (end ?? -Infinity)) };
  }

  clear(): void {
    this.samples = [];
    this.events = [];
    this.last = -Infinity;
    this.crashed = false;
    this.flight++;
  }
}

/** The last flight in these pieces, in order, as a recording; undefined: there is none. */
export function joinPieces(pieces: readonly FlightPiece[], meta: FlightRecording['meta']): FlightRecording | undefined {
  const last = pieces.at(-1);
  if (!last) return undefined;
  const of = pieces.filter((p) => p.flight === last.flight), samples = of.flatMap((p) => p.samples), from = samples[0] ?? 0;
  return {
    format: FLIGHT_RECORDING_FORMAT, version: FLIGHT_RECORDING_VERSION, meta, rate: RECORDING_RATE,
    samples: samples.map((v, i) => round(v, fine(i % RECORDING_STRIDE) ? 10000 : 1000)),
    events: of.flatMap((p) => p.events).filter((e) => e.t >= from).map((e) => ({ ...e, at: e.at.map((v) => round(v, 1000)) })),
  };
}

const round = (v: number, by: number) => Math.round(v * by) / by;
/** The orientation and the sticks, kept finer than the clock, places and speeds. */
const fine = (k: number) => (k >= 4 && k <= 7) || k >= 11;

/** A file read back: a recording if it is one of this version, else undefined. */
export function parseFlightRecording(value: unknown): FlightRecording | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const r = value as Partial<FlightRecording>;
  if (r.format !== FLIGHT_RECORDING_FORMAT || r.version !== FLIGHT_RECORDING_VERSION) return undefined;
  if (typeof r.rate !== 'number' || !Array.isArray(r.samples) || r.samples.length % RECORDING_STRIDE !== 0 || !r.samples.every(Number.isFinite)) return undefined;
  if (!Array.isArray(r.events) || !r.meta || typeof r.meta !== 'object') return undefined;
  if (!(r.rate > 0) || !r.events.every((e: Partial<RecordingEvent> | null) => Number.isFinite(e?.t) && Array.isArray(e?.at) && e.at.length === 3 && e.at.every(Number.isFinite))) return undefined;
  return r as FlightRecording;
}

/** Where the aircraft was, as a ghost (race/recording.ts: ghostPose finds it at any moment); its clock starts at 0. */
export function recordingGhost(r: FlightRecording): Ghost | undefined {
  const s = r.samples, out: number[] = [];
  if (s.length < 2 * RECORDING_STRIDE) return undefined;
  for (let i = 0; i < s.length; i += RECORDING_STRIDE) out.push(s[i] - s[0], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5], s[i + 6], s[i + 7]);
  return { version: GHOST_VERSION, lapTime: s[s.length - RECORDING_STRIDE] - s[0], samples: out };
}

/** The number of the last sample at or before t (the first for an earlier t). */
function sampleAt({ samples }: FlightRecording, t: number): number {
  let lo = 0, hi = samples.length / RECORDING_STRIDE;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid * RECORDING_STRIDE] <= t) lo = mid; else hi = mid;
  }
  return lo;
}

/** The recording's first and last moments, on its own clock, s. */
export const recordingSpan = ({ samples }: FlightRecording): readonly [from: number, to: number] =>
  [samples[0], samples[samples.length - RECORDING_STRIDE]];

/** Only what was flown from one moment to another, as a recording of its own; at least two samples. */
export function cutRecording(r: FlightRecording, from: number, to: number): FlightRecording {
  const count = r.samples.length / RECORDING_STRIDE;
  const first = Math.max(0, Math.min(count - 2, sampleAt(r, from))), last = Math.max(first + 1, sampleAt(r, to));
  const samples = r.samples.slice(first * RECORDING_STRIDE, (last + 1) * RECORDING_STRIDE), [start, end] = [samples[0], samples[samples.length - RECORDING_STRIDE]];
  return { ...r, samples, events: r.events.filter((e) => e.t >= start && e.t <= end) };
}

/** How fast it flew and what the sticks did at a moment, as last sampled. */
export function recordedAt(r: FlightRecording, t: number): { velocity: Vec3; sticks: Pick<Controls, 'roll' | 'pitch' | 'yaw' | 'throttle'> } {
  const s = r.samples, i = sampleAt(r, t) * RECORDING_STRIDE;
  return { velocity: [s[i + 8], s[i + 9], s[i + 10]], sticks: { roll: s[i + 11], pitch: s[i + 12], yaw: s[i + 13], throttle: s[i + 14] } };
}
