// Missions as data (TODO.md, Mission mode; ARCHITECTURE.md, "Seams"): objectives flown in
// order on one map, each done when its trigger fires. Versioned JSON, checked by
// parseMission, as race tracks are. Positions are in the map's fixed frame (x east, y up,
// z north, metres), tagged as such ("Coordinates for world-spanning content", Decide early).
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
 * - landing: touching down, in a zone if given, no faster than maxSpeed m/s if given.
 * - zone: being in the zone, for hold seconds on end if given (a hover over a spot), no
 *   faster than maxSpeed m/s if given (a rescue: low and still over the person).
 * - gate: flying through a gate (gates.ts), along its heading.
 * - pursuit: staying within radius m of a target that moves along path at speed m/s from
 *   path[0] once this objective is next, for seconds in all (not on end). The target stops at
 *   the path's end, or goes round again with loop.
 * - manoeuvre: an air show figure, a whole loop or roll within `within` seconds (default
 *   MANOEUVRE_WINDOW): see MissionRunner for how each is told.
 */
export type MissionTrigger =
  | { kind: 'takeoff' }
  | { kind: 'landing'; zone?: MissionZone; maxSpeed?: number }
  | { kind: 'zone'; zone: MissionZone; hold?: number; maxSpeed?: number }
  | { kind: 'gate'; gate: Gate }
  | { kind: 'pursuit'; path: Vec3[]; speed: number; radius: number; seconds: number; loop?: boolean }
  | { kind: 'manoeuvre'; manoeuvre: Manoeuvre; within?: number };

export type Manoeuvre = 'loop' | 'roll';
export const MANOEUVRES: readonly Manoeuvre[] = ['loop', 'roll'];
/** Seconds a loop or roll may take, by default. */
export const MANOEUVRE_WINDOW = 20;

export interface MissionObjective {
  /** Stable within the mission ('pickup', 'drop'…): the words are in the locales, by mission and id. */
  id: string;
  trigger: MissionTrigger;
}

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
      if (t.maxSpeed !== undefined && !positive(t.maxSpeed)) fail(`${where}.maxSpeed`);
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
      return;
    }
    default: fail(`${where}.kind`);
  }
}

/**
 * A mission from JSON (a built-in file, later an import or an editor), checked: throws
 * MissionError listing every problem. Optional fields get their defaults.
 */
export function parseMission(json: unknown): Mission {
  const problems: string[] = [];
  const fail = (p: string) => { problems.push(p); };
  if (!isObject(json)) throw new MissionError(['not an object']);
  const m = json;
  if (m.version !== MISSION_VERSION) fail(`version ${String(m.version)} (expected ${MISSION_VERSION})`);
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
  if (m.timeLimit !== undefined && !positive(m.timeLimit)) fail('timeLimit');
  if (m.failOnCrash !== undefined && typeof m.failOnCrash !== 'boolean') fail('failOnCrash');
  if (m.suggested !== undefined && !(Array.isArray(m.suggested) && m.suggested.every((s) => typeof s === 'string'))) fail('suggested');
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
  };
}

/** Whether a point is in a zone. */
export function inZone(zone: MissionZone, p: Vec3): boolean {
  const dx = p[0] - zone.center[0], dz = p[2] - zone.center[2];
  if (dx * dx + dz * dz > zone.radius * zone.radius) return false;
  const dy = p[1] - zone.center[1];
  return dy >= -(zone.below ?? Infinity) && dy <= (zone.above ?? Infinity);
}

/** A path's length, m, back to its start with loop. */
export function pathLength(path: readonly Vec3[], loop = false): number {
  let total = 0;
  const n = path.length;
  for (let i = 0; i < (loop ? n : n - 1); i++) {
    const a = path[i], b = path[(i + 1) % n];
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

/**
 * The point distance m along a path of straight legs: held at the end, or wrapped round
 * with loop.
 */
export function pathPoint(path: readonly Vec3[], distance: number, loop = false): Vec3 {
  const n = path.length;
  const total = pathLength(path, loop);
  if (n < 2 || total <= 0) return [...path[0]];
  let d = loop ? ((distance % total) + total) % total : Math.max(0, Math.min(total, distance));
  for (let i = 0; i < (loop ? n : n - 1); i++) {
    const a = path[i], b = path[(i + 1) % n];
    const leg = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (d <= leg && leg > 0) {
      const f = d / leg;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }
    d -= leg;
  }
  return [...path[loop ? 0 : n - 1]];
}
