// Missions as data (TODO.md, Mission mode; ARCHITECTURE.md, "Seams"): objectives flown in
// order on one map, each done when its trigger fires. Versioned JSON, checked by
// parseMission, as race tracks are. Positions are in the map's fixed frame (x east, y up,
// z north, metres), tagged as such ("Coordinates for world-spanning content", Decide early).
import { SPOT_KINDS, type SpotKind } from '../aircraft.ts';
import { type Gate, type GateKind } from '../gates.ts';
import type { Vec3 } from '../math.ts';

export const MISSION_VERSION = 1;

/**
 * A place: a cylinder standing on `center`, `radius` m across the ground. y within
 * `below` m under and `above` m over center counts (default: any height).
 */
export interface MissionZone { center: Vec3; radius: number; below?: number; above?: number }

/**
 * What finishes an objective.
 * - takeoff: leaving the ground (anywhere).
 * - landing: touching down, no faster than maxSpeed m/s if given, in a zone if given or rolling
 *   into it afterwards, from any side; with roll, once it has then rolled that many seconds, or stopped (a crash meanwhile still counts).
 * - zone: being in the zone, for hold seconds on end if given (a hover over a spot), no
 *   faster than maxSpeed m/s if given (a rescue: low and still over the person).
 * - gate: flying through a gate (gates.ts), along its heading, or from either side with eitherWay.
 * - pursuit: staying within radius m of a target that flies the smooth curve path pulls it along
 *   (flightPath.ts) at speed m/s from path[0] once this objective is next, for seconds in all
 *   (not on end). The target stops at the path's end, or goes round again with loop.
 * - manoeuvre: an air show figure, a whole loop, roll or steep turn (a full circle, left or right)
 *   within `within` seconds (default MANOEUVRE_WINDOW): see MissionRunner for how each is told.
 */
export type MissionTrigger =
  | { kind: 'takeoff' }
  | { kind: 'landing'; zone?: MissionZone; maxSpeed?: number; roll?: number }
  | { kind: 'zone'; zone: MissionZone; hold?: number; maxSpeed?: number }
  | { kind: 'gate'; gate: Gate; eitherWay?: boolean }
  | { kind: 'pursuit'; path: Vec3[]; speed: number; radius: number; seconds: number; loop?: boolean }
  | { kind: 'manoeuvre'; manoeuvre: Manoeuvre; within?: number };

export type Manoeuvre = 'loop' | 'roll' | 'turnLeft' | 'turnRight';
export const MANOEUVRES: readonly Manoeuvre[] = ['loop', 'roll', 'turnLeft', 'turnRight'];
/** Seconds a figure may take, by default. */
export const MANOEUVRE_WINDOW = 20;

export interface MissionObjective {
  /** Stable within the mission ('pickup', 'drop'…): the words are in the locales, by mission and id. */
  id: string;
  trigger: MissionTrigger;
  /** A delivery: the load comes aboard when this objective is done, or is delivered by it. */
  cargo?: CargoStep;
}

export type CargoStep = 'load' | 'unload';
export const CARGO_STEPS: readonly CargoStep[] = ['load', 'unload'];

/**
 * A delivery's load (objectives with cargo 'load' and 'unload'). While it is aboard, a landing
 * coming down faster than maxDescent m/s, or a crash (even where the mission allows crashes),
 * breaks it and fails the mission.
 */
export interface MissionCargo { maxDescent: number }

/** A runway to land on, in the map frame, its ends at landing height. */
export interface Runway { from: Vec3; to: Vec3 }

/**
 * An engine failure to land from: the engine stops `at` seconds after the start, or when the
 * objective `after` is done (one of the two). MissionRunner says when; the game closes the
 * throttle from then on (withEngineOut). With a runway, an airplane with flaps is told when
 * to lower them on the way to it (flapCalls.ts).
 */
export interface EngineFailure { at?: number; after?: string; runway?: Runway }

/** What is different for a kind of aircraft: a full-size airplane needs the long runway, and flies no loops. */
export interface MissionVariant { start?: Mission['start']; objectives?: MissionObjective[]; timeLimit?: number }

/** One level of a mission: what it changes, and what it changes further for a kind of aircraft. */
export interface MissionLevel extends MissionVariant { variants?: Partial<Record<SpotKind, MissionVariant>> }

export interface Mission {
  version: number;
  id: string;
  /** FieldMap.id. */
  map: string;
  /** The frame positions are in: the map's own. */
  frame: 'map';
  /** Where the aircraft starts: on the surface there, or flying (agl and speed, as SpawnOptions). */
  start: { position: Vec3; heading: number; agl?: number; speed?: number };
  objectives: MissionObjective[];
  /** Seconds from the start to finish every objective; none: no limit. */
  timeLimit?: number;
  /** A crash fails the mission (default true). */
  failOnCrash: boolean;
  /** Aircraft ids the menu suggests. */
  suggested?: string[];
  /** A delivery's load, when objectives load and unload one. */
  cargo?: MissionCargo;
  /** The engine stops partway, for a forced landing. */
  engineFailure?: EngineFailure;
  /** The mission as some kinds of aircraft fly it (missionFor). */
  variants?: Partial<Record<SpotKind, MissionVariant>>;
  /** Levels to choose from, the easiest first (missionFor); none: the mission has only one. */
  levels?: MissionLevel[];
}

export class MissionError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid mission: ${problems.join('; ')}`);
    this.problems = problems;
  }
}

const GATE_KINDS: readonly GateKind[] = ['square', 'arch', 'ring', 'pole', 'bar', 'checkpoint', 'startFinish'];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNumber);
const positive = (v: unknown) => isNumber(v) && v > 0;

function checkZone(z: unknown, where: string, fail: (p: string) => void) {
  if (!isObject(z)) return fail(where);
  if (!isVec3(z.center)) fail(`${where}.center`);
  if (!positive(z.radius)) fail(`${where}.radius`);
  for (const k of ['below', 'above'] as const) if (z[k] !== undefined && !(isNumber(z[k]) && z[k] >= 0)) fail(`${where}.${k}`);
}

function checkTrigger(t: unknown, where: string, fail: (p: string) => void) {
  if (!isObject(t)) return fail(where);
  switch (t.kind) {
    case 'takeoff': return;
    case 'landing':
      if (t.zone !== undefined) checkZone(t.zone, `${where}.zone`, fail);
      for (const k of ['maxSpeed', 'roll'] as const) if (t[k] !== undefined && !positive(t[k])) fail(`${where}.${k}`);
      return;
    case 'zone':
      checkZone(t.zone, `${where}.zone`, fail);
      if (t.hold !== undefined && !(isNumber(t.hold) && t.hold >= 0)) fail(`${where}.hold`);
      if (t.maxSpeed !== undefined && !positive(t.maxSpeed)) fail(`${where}.maxSpeed`);
      return;
    case 'pursuit':
      if (!(Array.isArray(t.path) && t.path.length >= 2 && t.path.every(isVec3))) fail(`${where}.path`);
      for (const k of ['speed', 'radius', 'seconds'] as const) if (!positive(t[k])) fail(`${where}.${k}`);
      if (t.loop !== undefined && typeof t.loop !== 'boolean') fail(`${where}.loop`);
      return;
    case 'manoeuvre':
      if (!MANOEUVRES.includes(t.manoeuvre as Manoeuvre)) fail(`${where}.manoeuvre`);
      if (t.within !== undefined && !positive(t.within)) fail(`${where}.within`);
      return;
    case 'gate': {
      const g = t.gate;
      if (!isObject(g)) return fail(`${where}.gate`);
      if (!GATE_KINDS.includes(g.kind as GateKind)) fail(`${where}.gate.kind`);
      if (!isVec3(g.position)) fail(`${where}.gate.position`);
      if (!isNumber(g.heading)) fail(`${where}.gate.heading`);
      if (!(isNumber(g.width) && g.width >= 0)) fail(`${where}.gate.width`);
      if (!positive(g.height)) fail(`${where}.gate.height`);
      if (t.eitherWay !== undefined && typeof t.eitherWay !== 'boolean') fail(`${where}.eitherWay`);
      return;
    }
    default: fail(`${where}.kind`);
  }
}

/** An unchecked value for a problem's text. String() throws on an object like {"toString": 0}. */
const printed = (x: unknown): string => (x !== null && typeof x === 'object' ? 'object' : String(x));

/**
 * A mission from JSON (a built-in file, later an import or an editor), checked: throws
 * MissionError listing every problem. Optional fields get their defaults.
 */
export function parseMission(json: unknown): Mission {
  const problems: string[] = [];
  const fail = (p: string) => { problems.push(p); };
  if (!isObject(json)) throw new MissionError(['not an object']);
  const m = json;
  if (m.version !== MISSION_VERSION) fail(`version ${printed(m.version)} (expected ${MISSION_VERSION})`);
  if (typeof m.id !== 'string' || !m.id) fail('id');
  if (typeof m.map !== 'string' || !m.map) fail('map');
  if ((m.frame ?? 'map') !== 'map') fail('frame');
  const start = m.start;
  if (!isObject(start) || !isVec3(start.position) || !isNumber(start.heading)) fail('start');
  else for (const k of ['agl', 'speed'] as const) if (start[k] !== undefined && !(isNumber(start[k]) && start[k] >= 0)) fail(`start.${k}`);
  const ids = new Set<string>();
  if (!Array.isArray(m.objectives) || m.objectives.length === 0) fail('objectives: none');
  else m.objectives.forEach((o: unknown, i) => {
    const where = `objectives[${i}]`;
    if (!isObject(o) || typeof o.id !== 'string' || !o.id) return fail(`${where}.id`);
    if (ids.has(o.id)) fail(`${where}: id ${o.id} used twice`);
    ids.add(o.id);
    checkTrigger(o.trigger, `${o.id}.trigger`, fail);
  });
  // A load comes aboard before it is delivered, one at a time; the cargo settings go with it.
  if (Array.isArray(m.objectives)) {
    let aboard = false, uses = false;
    for (const o of m.objectives as unknown[]) {
      if (!isObject(o) || o.cargo === undefined) continue;
      uses = true;
      if (!CARGO_STEPS.includes(o.cargo as CargoStep)) { fail(`${printed(o.id)}.cargo`); continue; }
      if (o.cargo === 'load' && aboard) fail(`${printed(o.id)}.cargo: a load is already aboard`);
      if (o.cargo === 'unload' && !aboard) fail(`${printed(o.id)}.cargo: nothing aboard to unload`);
      aboard = o.cargo === 'load';
    }
    if (uses && m.cargo === undefined) fail('cargo: needed by objectives that load or unload');
    else if (aboard) fail('cargo: load still aboard at the end');
  }
  if (m.cargo !== undefined && !(isObject(m.cargo) && positive(m.cargo.maxDescent))) fail('cargo.maxDescent');
  if (m.engineFailure !== undefined) {
    const f = m.engineFailure;
    const at = isObject(f) && f.at !== undefined, after = isObject(f) && f.after !== undefined;
    if (!isObject(f) || at === after) fail('engineFailure: at or after, one of the two');
    else if (at && !(isNumber(f.at) && f.at >= 0)) fail('engineFailure.at');
    else if (after && (typeof f.after !== 'string' || !ids.has(f.after) ||
      (Array.isArray(m.objectives) && m.objectives.at(-1)?.id === f.after))) fail('engineFailure.after');
    const r = isObject(f) ? f.runway : undefined;
    if (r !== undefined && !(isObject(r) && isVec3(r.from) && isVec3(r.to) &&
      (r.from[0] !== r.to[0] || r.from[2] !== r.to[2]))) fail('engineFailure.runway');
  }
  if (m.timeLimit !== undefined && !positive(m.timeLimit)) fail('timeLimit');
  if (m.failOnCrash !== undefined && typeof m.failOnCrash !== 'boolean') fail('failOnCrash');
  if (m.suggested !== undefined && !(Array.isArray(m.suggested) && m.suggested.every((s) => typeof s === 'string'))) fail('suggested');
  // The mission as changed must be a mission itself.
  const checkChanged = (changed: Record<string, unknown>, where: string) => {
    try { parseMission({ ...m, variants: undefined, levels: undefined, ...changed }); } catch (e) {
      if (!(e instanceof MissionError)) throw e;
      for (const p of e.problems) if (!problems.includes(p)) fail(`${where}: ${p}`);
    }
  };
  const checkVariants = (variants: unknown, base: Record<string, unknown>, where: string) => {
    if (variants === undefined) return;
    if (!isObject(variants)) return fail(where);
    for (const [kind, variant] of Object.entries(variants)) {
      if (!SPOT_KINDS.includes(kind as SpotKind) || !isObject(variant)) { fail(`${where}.${kind}`); continue; }
      checkChanged({ ...base, ...variant }, `${where}.${kind}`);
    }
  };
  checkVariants(m.variants, {}, 'variants');
  if (m.levels !== undefined) {
    if (!Array.isArray(m.levels) || m.levels.length < 2) fail('levels: two or more');
    else m.levels.forEach((level: unknown, i) => {
      if (!isObject(level)) return fail(`levels[${i}]`);
      const { variants, ...changes } = level;
      checkChanged(changes, `levels[${i}]`);
      checkVariants(variants, changes, `levels[${i}].variants`);
    });
  }
  if (problems.length) throw new MissionError(problems);
  return {
    version: MISSION_VERSION,
    id: m.id as string,
    map: m.map as string,
    frame: 'map',
    start: m.start as Mission['start'],
    objectives: m.objectives as MissionObjective[],
    ...(m.timeLimit !== undefined ? { timeLimit: m.timeLimit as number } : {}),
    failOnCrash: (m.failOnCrash as boolean | undefined) ?? true,
    ...(m.suggested ? { suggested: m.suggested as string[] } : {}),
    ...(m.cargo !== undefined ? { cargo: m.cargo as MissionCargo } : {}),
    ...(m.engineFailure !== undefined ? { engineFailure: m.engineFailure as EngineFailure } : {}),
    ...(m.variants !== undefined ? { variants: m.variants as Mission['variants'] } : {}),
    ...(m.levels !== undefined ? { levels: m.levels as MissionLevel[] } : {}),
  };
}

/** Whether a point is in a zone. */
export function inZone(zone: MissionZone, p: Vec3): boolean {
  const dx = p[0] - zone.center[0], dz = p[2] - zone.center[2];
  if (dx * dx + dz * dz > zone.radius * zone.radius) return false;
  const dy = p[1] - zone.center[1];
  return dy >= -(zone.below ?? Infinity) && dy <= (zone.above ?? Infinity);
}
