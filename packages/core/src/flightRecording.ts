// A flight's last minutes, kept while flying so that a bug report can carry the flight that showed
// it: where the aircraft was, which way it faced, how fast, what the sticks did, when it crashed and
// where it was put back, and why there (FlightSession.putBack). Pure data: the app keeps the
// recorder, saves the file and says what was flown (meta); a dev tool can fly it again as a ghost.
import type { Controls } from './input.ts';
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

/** Keeps the last `keep` seconds of a session's flight. Give it every frame; it samples at RECORDING_RATE. */
export class FlightRecorder {
  private samples: number[] = [];
  private events: RecordingEvent[] = [];
  private last = -Infinity;
  private crashed = false;
  private back: PutBack | undefined;

  readonly keep: number;
  constructor(keep = RECORDING_KEEP) { this.keep = keep; }

  /** t: the flight's clock, s (paused time not counted). */
  sample(t: number, session: FlightSession, controls: Controls): void {
    if (t < this.last) this.clear(); // a clock going back is a new flight
    const s = session.aircraft.state;
    // A place that is no number (a fault itself) would make the whole file unreadable.
    if (![...s.position, ...s.orientation, ...s.velocity].every(Number.isFinite)) return;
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
  recording(meta: FlightRecording['meta']): FlightRecording {
    const from = this.samples.length ? this.samples[0] : 0;
    return {
      format: FLIGHT_RECORDING_FORMAT, version: FLIGHT_RECORDING_VERSION, meta, rate: RECORDING_RATE,
      samples: this.samples.map((v, i) => round(v, fine(i % RECORDING_STRIDE) ? 10000 : 1000)),
      events: this.events.filter((e) => e.t >= from).map((e) => ({ ...e, at: e.at.map((v) => round(v, 1000)) })),
    };
  }

  clear(): void {
    this.samples = [];
    this.events = [];
    this.last = -Infinity;
    this.crashed = false;
  }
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
  return r as FlightRecording;
}

/** The recording as a ghost (race/recording.ts), to fly it again beside the aircraft; its clock starts at 0. */
export function recordingGhost(r: FlightRecording): Ghost | undefined {
  const s = r.samples, out: number[] = [];
  if (s.length < 2 * RECORDING_STRIDE) return undefined;
  for (let i = 0; i < s.length; i += RECORDING_STRIDE) out.push(s[i] - s[0], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5], s[i + 6], s[i + 7]);
  return { version: GHOST_VERSION, lapTime: s[s.length - RECORDING_STRIDE] - s[0], samples: out };
}
