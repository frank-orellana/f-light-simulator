// Race tracks as data (docs/RACING.md, "Tracks"): gates on a map, the order to fly them,
// where pilots start, and the race's rules. Versioned JSON, checked by parseTrack.
import { gateOpening, type Gate, type GateKind, type GateSide } from '../gates.ts';
import { parseMapObjects, type MapObjects } from '../props.ts';
import type { Vec3 } from '../math.ts';
import { OUTSIDE_COUNTDOWN_MAX, RACE_RADIUS_MAX, RACE_RADIUS_MIN, polygonCrossesItself } from './area.ts';

export const TRACK_VERSION = 1;

export interface RaceGate extends Gate {
  /** Stable within the track, e.g. 'g7': splits, edits and network messages name it. */
  id: string;
  /** A variant of the kind's look ('legs', 'hanging', 'flag'…), for the renderer. */
  look?: string;
  /**
   * Checkpoints only: it must be flown through, as any gate. Without it a checkpoint is a waypoint:
   * the guide goes through it, and once flown through, a crash puts the aircraft back there.
   */
  required?: boolean;
}

/**
 * One step of the course: a gate, maybe flown against its heading (a figure 8), or either way
 * (twoWay: through it from either side counts; then reverse does not apply).
 */
export interface CourseStep {
  gate: string;
  reverse?: boolean;
  twoWay?: boolean;
}

/** Where an aircraft starts: on the surface there, or flying (agl and speed, as SpawnOptions). */
export interface StartSlot {
  id: string;
  /** World metres; y is ignored on the ground (the surface there is used). */
  position: Vec3;
  heading: number;
  agl?: number;
  speed?: number;
  /** The RC pilot's eyes for the ground view, if not the map's. */
  pilot?: Vec3;
}

export type TrackLayout = 'oneWay' | 'circuit';
/**
 * laps: a one-way run, or a set number of laps on a circuit. bestLap: endless laps, the best
 * kept. practice: endless laps, nothing kept.
 */
export const RACE_FORMATS = ['laps', 'bestLap', 'practice'] as const;
export type RaceFormat = typeof RACE_FORMATS[number];
/**
 * mustPass: the next gate does not count until a missed one is flown. penalty: add
 * penaltySeconds and carry on. voidLap: carry on, but the lap does not count.
 */
export type MissedGateRule = 'mustPass' | 'penalty' | 'voidLap';
/** After a crash: back at the last gate passed with the clock running, or the run starts again. */
export type CrashRule = 'lastGate' | 'restart';
export type GuideMode = 'full' | 'ahead' | 'off';

export interface RaceTrack {
  version: number;
  id: string;
  /** FieldMap.id. */
  map: string;
  /** Additive props and roads only for this course. */
  scenery?: MapObjects;
  layout: TrackLayout;
  format: RaceFormat;
  /** Laps to fly: 1 for one-way, 0 for the endless formats. */
  laps: number;
  /** standing: held on a slot until the countdown ends. flying: the clock starts at the first gate. */
  start: 'standing' | 'flying';
  gates: RaceGate[];
  /**
   * The course, first gate first. One-way: ends at its last gate. Circuit: its first gate is
   * the start/finish, listed once; each lap ends by passing it again.
   */
  sequence: CourseStep[];
  slots: StartSlot[];
  missedGate: MissedGateRule;
  penaltySeconds?: number;
  crash: CrashRule;
  solidGates: boolean;
  guide: GuideMode;
  /** Aircraft ids the menu suggests first; any aircraft that fits may fly (fitsTrack). */
  suggested?: string[];
  /**
   * The race radius, m (RACE_RADIUS_MIN to RACE_RADIUS_MAX): the race draws the world within
   * this of its race line, ending in haze (race/area.ts; RACING.md, "The race area").
   */
  raceRadius?: number;
  /**
   * The fly area polygon, x and z of each corner, m: leaving it starts the countdown. It lies
   * inside the haze or along it, so it needs a race radius.
   */
  flyArea?: [number, number][];
  /** Seconds outside the fly area before the pilot restarts; none: the aircraft kind's (OUTSIDE_COUNTDOWN). */
  outsideCountdown?: number;
}

/**
 * An aircraft fits through a gate when its span times this is no more than the opening:
 * room to get through without threading a needle.
 */
export const FIT_CLEARANCE = 1.25;

/**
 * The course steps (sequence indexes) that must be flown: all but the checkpoints that are only
 * waypoints. The first gate, and the last of a one-way course, always count: the run starts and ends there.
 */
export function countedSteps(track: Pick<RaceTrack, 'gates' | 'sequence' | 'layout'>): number[] {
  const waypoint = new Set(track.gates.filter((g) => g.kind === 'checkpoint' && !g.required).map((g) => g.id));
  const last = track.layout === 'oneWay' ? track.sequence.length - 1 : 0;
  return track.sequence.map((_, i) => i).filter((i) => i === 0 || i === last || !waypoint.has(track.sequence[i].gate));
}

/** The smallest opening in the course, m; Infinity if no gate encloses the aircraft. */
export function trackOpening(track: RaceTrack): number {
  const byId = new Map(track.gates.map((g) => [g.id, g]));
  let least = Infinity;
  for (const i of countedSteps(track)) {
    const g = byId.get(track.sequence[i].gate);
    const opening = g && gateOpening(g);
    if (opening !== undefined) least = Math.min(least, opening);
  }
  return least;
}

/** Whether an aircraft of this span (m, AircraftSpec.span) may fly the track. */
export const fitsTrack = (span: number, track: RaceTrack) => span * FIT_CLEARANCE <= trackOpening(track);

/** Laps a run needs; 0: endless. */
export const lapsToFly = (track: RaceTrack) =>
  track.format !== 'laps' ? 0 : track.layout === 'oneWay' ? 1 : Math.max(1, track.laps);

export class TrackError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid race track: ${problems.join('; ')}`);
    this.problems = problems;
  }
}

const KINDS: readonly GateKind[] = ['square', 'arch', 'ring', 'pole', 'bar', 'checkpoint', 'startFinish'];
const SIDES: readonly GateSide[] = ['left', 'right', 'above', 'below'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNumber);
const oneOf = <T extends string>(v: unknown, options: readonly T[]): v is T => options.includes(v as T);
/** A value as String writes it; JSON such as {"toString": 1} breaks String, and is shown as an object. */
const shown = (v: unknown) => { try { return String(v); } catch { return Object.prototype.toString.call(v); } };

/**
 * A track from JSON (a built-in file, an import, the builder), checked: throws TrackError
 * listing every problem. Optional fields get their defaults.
 */
export function parseTrack(json: unknown): RaceTrack {
  return readTrack(json, false);
}

/** The editor can reopen a course while gates, steps or start slots are still missing. */
export function parseTrackDraft(json: unknown): RaceTrack {
  return readTrack(json, true);
}

function readTrack(json: unknown, draft: boolean): RaceTrack {
  const problems: string[] = [];
  const fail = (p: string) => { problems.push(p); };
  if (!isObject(json)) throw new TrackError(['not an object']);
  const t = json;
  if (t.version !== TRACK_VERSION) fail(`version ${shown(t.version)} (expected ${TRACK_VERSION})`);
  if (typeof t.id !== 'string' || !t.id) fail('id');
  if (typeof t.map !== 'string' || !t.map) fail('map');
  if (!oneOf(t.layout, ['oneWay', 'circuit'] as const)) fail('layout');
  if (!oneOf(t.format, RACE_FORMATS)) fail('format');
  if (!oneOf(t.start ?? 'standing', ['standing', 'flying'] as const)) fail('start');
  if (!oneOf(t.missedGate ?? 'mustPass', ['mustPass', 'penalty', 'voidLap'] as const)) fail('missedGate');
  if (!oneOf(t.crash ?? 'lastGate', ['lastGate', 'restart'] as const)) fail('crash');
  if (!oneOf(t.guide ?? 'ahead', ['full', 'ahead', 'off'] as const)) fail('guide');

  const gates: RaceGate[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(t.gates) || (!draft && t.gates.length === 0)) fail('gates: none');
  else t.gates.forEach((g: unknown, i) => {
    const where = `gates[${i}]`;
    if (!isObject(g)) return fail(where);
    if (typeof g.id !== 'string' || !g.id) return fail(`${where}.id`);
    if (ids.has(g.id)) fail(`${where}: id ${g.id} used twice`);
    ids.add(g.id);
    if (!oneOf(g.kind, KINDS)) fail(`${g.id}.kind`);
    if (!isVec3(g.position)) fail(`${g.id}.position`);
    if (!isNumber(g.heading)) fail(`${g.id}.heading`);
    for (const k of ['pitch', 'roll', 'reach', 'extend'] as const) if (g[k] !== undefined && !isNumber(g[k])) fail(`${g.id}.${k}`);
    if (g.required !== undefined && typeof g.required !== 'boolean') fail(`${g.id}.required`);
    if (!isNumber(g.width) || g.width < 0) fail(`${g.id}.width`);
    if (!isNumber(g.height) || g.height <= 0) fail(`${g.id}.height`);
    if (g.side !== undefined && !oneOf(g.side, SIDES)) fail(`${g.id}.side`);
    if (g.kind === 'pole' && oneOf(g.side, ['above', 'below'] as const)) fail(`${g.id}.side: a pole is passed left or right`);
    if (g.kind === 'bar' && oneOf(g.side, ['left', 'right'] as const)) fail(`${g.id}.side: a bar is passed above or below`);
    if (g.kind !== 'pole' && isNumber(g.width) && g.width <= 0) fail(`${g.id}.width`);
    gates.push(g as unknown as RaceGate);
  });

  const sequence: CourseStep[] = [];
  if (!Array.isArray(t.sequence) || (!draft && t.sequence.length === 0)) fail('sequence: empty');
  else t.sequence.forEach((s: unknown, i) => {
    if (!isObject(s) || typeof s.gate !== 'string') return fail(`sequence[${i}]`);
    if (!ids.has(s.gate)) fail(`sequence[${i}]: no gate ${s.gate}`);
    if (s.twoWay !== undefined && typeof s.twoWay !== 'boolean') fail(`sequence[${i}].twoWay`);
    if (s.twoWay && s.reverse) fail(`sequence[${i}]: a two-way step has no reverse`);
    sequence.push(s.twoWay ? { gate: s.gate, twoWay: true } : s.reverse ? { gate: s.gate, reverse: true } : { gate: s.gate });
  });
  if (!draft && t.layout === 'circuit' && sequence.length < 2) fail('sequence: a circuit needs two gates or more');
  if (t.layout === 'oneWay' && t.format !== 'laps') fail('format: endless formats need a circuit');

  const slots: StartSlot[] = [];
  if (!Array.isArray(t.slots) || (!draft && t.slots.length === 0)) fail('slots: none');
  else t.slots.forEach((s: unknown, i) => {
    if (!isObject(s) || typeof s.id !== 'string' || !isVec3(s.position) || !isNumber(s.heading)) return fail(`slots[${i}]`);
    slots.push(s as unknown as StartSlot);
  });

  if (t.laps !== undefined && (!isNumber(t.laps) || t.laps < 0 || !Number.isInteger(t.laps))) fail('laps');
  if (t.layout === 'circuit' && t.format === 'laps' && t.laps === 0) fail('laps: a laps race needs one lap or more');
  if (t.penaltySeconds !== undefined && (!isNumber(t.penaltySeconds) || t.penaltySeconds < 0)) fail('penaltySeconds');
  if (t.suggested !== undefined && !(Array.isArray(t.suggested) && t.suggested.every((s) => typeof s === 'string'))) fail('suggested');
  if (t.raceRadius !== undefined && !(isNumber(t.raceRadius) && t.raceRadius >= RACE_RADIUS_MIN && t.raceRadius <= RACE_RADIUS_MAX)) {
    fail(`raceRadius: ${RACE_RADIUS_MIN} to ${RACE_RADIUS_MAX} m`);
  }
  if (t.outsideCountdown !== undefined && !(isNumber(t.outsideCountdown) && t.outsideCountdown > 0 && t.outsideCountdown <= OUTSIDE_COUNTDOWN_MAX)) {
    fail(`outsideCountdown: more than 0, up to ${OUTSIDE_COUNTDOWN_MAX} s`);
  }
  if (t.flyArea !== undefined) {
    const corners = t.flyArea;
    if (!Array.isArray(corners) || corners.length < 3 || !corners.every((c) => Array.isArray(c) && c.length === 2 && c.every(isNumber))) {
      fail('flyArea: three corners or more, each [x, z]');
    } else {
      if (polygonCrossesItself(corners as [number, number][])) fail('flyArea: its edges cross');
      if (t.raceRadius === undefined) fail('flyArea: needs a raceRadius');
    }
  }
  let scenery: MapObjects | undefined;
  if (t.scenery !== undefined) {
    try {
      scenery = parseMapObjects(t.scenery);
      if (scenery.map !== t.map) fail('scenery.map');
    } catch (e) {
      fail(String(e));
    }
  }
  if (problems.length) throw new TrackError(problems);

  const format = t.format as RaceFormat;
  return {
    version: TRACK_VERSION,
    id: t.id as string,
    map: t.map as string,
    ...(scenery ? { scenery } : {}),
    layout: t.layout as TrackLayout,
    format,
    laps: format === 'laps' ? (t.layout === 'oneWay' ? 1 : (t.laps as number | undefined) ?? 3) : 0,
    start: (t.start as RaceTrack['start'] | undefined) ?? 'standing',
    gates,
    sequence,
    slots,
    missedGate: (t.missedGate as MissedGateRule | undefined) ?? 'mustPass',
    penaltySeconds: (t.penaltySeconds as number | undefined) ?? 2,
    crash: (t.crash as CrashRule | undefined) ?? 'lastGate',
    solidGates: (t.solidGates as boolean | undefined) ?? true,
    guide: (t.guide as GuideMode | undefined) ?? 'ahead',
    ...(t.suggested ? { suggested: t.suggested as string[] } : {}),
    ...(t.raceRadius !== undefined ? { raceRadius: t.raceRadius as number } : {}),
    ...(t.flyArea !== undefined ? { flyArea: (t.flyArea as [number, number][]).map(([x, z]) => [x, z] as [number, number]) } : {}),
    ...(t.outsideCountdown !== undefined ? { outsideCountdown: t.outsideCountdown as number } : {}),
  };
}
