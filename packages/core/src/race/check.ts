// The track checker (docs/RACING.md, "Track checker"): whether a race's gates can be flown in
// course order on its map. It flies a line through every gate's middle, round anything in the
// way, with the race runner itself, and checks the gates and start slots against the map: the
// flying area, the ground, the map's structures and trees, the room under a bridge, and the
// slots' spacing. Problems are data (a code and what it concerns), for a test or the builder's
// list; nothing here is drawn or shown.
import { AIRCRAFT, isFlyable, offeredIn } from '../aircraft.ts';
import { gateAxes, gateMiddle, gateCrossing, gateRegion, gateSolids, type Gate } from '../gates.ts';
import { heightAt, insideField, type FieldMap, type Structure } from '../map.ts';
import type { Vec3 } from '../math.ts';
import { bottomAt, fieldWorld, insideStructure, mapStructures, topAt, touch } from '../world.ts';
import { inPolygon, inRaceArea, raceArea, segmentsCross, type Flat } from './area.ts';
import { raceMap } from './scenery.ts';
import { COUNTDOWN, RaceRunner, type RaceEvent } from './runner.ts';
import { countedSteps, FIT_CLEARANCE, lapsToFly, trackOpening, type CourseStep, type RaceTrack } from './track.ts';

/** How far before and after a gate's middle the checked line flies straight through it, m. */
export const LEAD = 3;
/** Start slots closer than this (m, across the ground) are on top of each other, whatever flies. */
export const MIN_SLOT_GAP = 2;
/** The checked line is tested for solids every this many metres (thinner than a pole). */
const SAMPLE = 0.1;
/** A gate's base may sit this far under the surface (a gate on a runway's paint). */
const BASE_SINK = 0.1;
/** A structure whose underside is this far above the ground under it is a deck (a bridge). */
const DECK = 0.5;
/** Climbs over the way (m above the higher end), then offsets to either side (m), tried in turn. */
const CLIMBS = [5, 10, 20, 40, 80];
const SIDESTEPS = [5, 10, 20, 40];
/** The checked line's speed and step, for the race runner (m/s, s). */
const SPEED = 10;
const STEP = 0.02;

export type TrackProblemCode =
  /** A gate or slot outside the flying area that follows the aircraft: it cannot be reached. */
  | 'outsideArea'
  /** Outside the ground view's area (the RC pilot's sight): fine for FPV and chase views only. */
  | 'outsideGroundView'
  /** Part of the gate's opening is under the ground. */
  | 'buried'
  /** Part of the gate's opening is inside a structure, a tree or another gate. */
  | 'inSolid'
  /** The straight run through the gate (LEAD before and after) hits something. */
  | 'blockedGate'
  /** No line found from the gate (or slot) before to this one: neither straight nor round. */
  | 'unreachable'
  /** The straight line from the gate before hits something; a way round is clear. */
  | 'detour'
  /** Flying the checked line, the race runner did not count every gate in order. */
  | 'order'
  /** The room under a deck on the line is less than the course's smallest gate. */
  | 'lowClearance'
  /** No race aircraft fits through the course (its gates and the room under decks). */
  | 'noAircraft'
  /** Two start slots closer than the widest aircraft that may race needs. */
  | 'slotsTooClose'
  /** A start slot inside a gate's solid frame. */
  | 'slotInGate'
  /** A start slot under a deck: the aircraft starts on top of it, the highest surface. */
  | 'slotOnDeck'
  /** A circuit whose first gate is not a start/finish gate. */
  | 'noStartFinish'
  /** The flown line, a gate or a slot leaves the race's fly area polygon, or its haze (race/area.ts). */
  | 'outsideRaceArea'
  /** The fly area polygon's edge cuts into a gate's straight run-up or exit (LEAD). */
  | 'flyAreaCutsRunUp';

export interface TrackProblem {
  /** error: the track is broken. warning: worth a look, the race still works. */
  level: 'error' | 'warning';
  code: TrackProblemCode;
  /** The gate and its course step (sequence index), where it concerns one. */
  gate?: string;
  step?: number;
  /** The slot, where it concerns one; other: the second slot or gate. */
  slot?: string;
  other?: string;
  /** What is in the way: 'ground', 'tree', a structure's kind, or 'gate' (other then names it). */
  hit?: string;
  /** Where, world metres. */
  at?: Vec3;
  /** A measure: a distance or a room, m. */
  value?: number;
}

export interface TrackCheck {
  problems: TrackProblem[];
  /** No errors. */
  ok: boolean;
  /** The line the check flew: the start, then each gate's middle, every lap. */
  path: Vec3[];
  /** The least room under a deck along the line, m; Infinity when it flies under none. */
  clearance: number;
  /** What an aircraft must fit through: the smallest gate (trackOpening) or the room under a deck. */
  opening: number;
  /** Race aircraft that fit through it (ids, AIRCRAFT order). */
  fits: string[];
}

export interface TrackCheckOptions {
  /** More structures on the map: the map objects' boxes (props.ts objectBoxes, boxStructure). */
  structures?: readonly Structure[];
}

interface Hit { hit: string; other?: string; at: Vec3 }

/** The way to fly a course step: along its heading, against it, or (two-way) from whichever side `from` is on. */
function direction(gate: Gate, step: CourseStep, from: Vec3): Vec3 {
  const { normal } = gateAxes(gate);
  const m = gateMiddle(gate);
  let sign = step.reverse ? -1 : 1;
  if (step.twoWay) {
    const d = (from[0] - m[0]) * normal[0] + (from[1] - m[1]) * normal[1] + (from[2] - m[2]) * normal[2];
    sign = d > 0 ? -1 : 1;
  }
  return [normal[0] * sign, normal[1] * sign, normal[2] * sign];
}

const along = (p: Vec3, d: Vec3, k: number): Vec3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
const dist = (a: Vec3, b: Vec3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Offsets across a length, centred, every `step` or closer, its ends 5% in. */
function spread(length: number, step: number): number[] {
  const n = Math.max(2, Math.ceil(length / step));
  return [...Array(n + 1).keys()].map((k) => (k / n - 0.5) * length * 0.9);
}

/** Points along a polyline every SAMPLE metres, both ends included. */
function samples(line: readonly Vec3[]): Vec3[] {
  const out: Vec3[] = [line[0]];
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k];
    const n = Math.max(1, Math.ceil(dist(a, b) / SAMPLE));
    for (let s = 1; s <= n; s++) out.push([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n, a[2] + (b[2] - a[2]) * s / n]);
  }
  return out;
}

/**
 * Checks a parsed track on its map (the map with its terrain, where it has one): every problem
 * found, the line flown, and what may fly it.
 */
export function checkTrack(track: RaceTrack, map: FieldMap, options: TrackCheckOptions = {}): TrackCheck {
  const problems: TrackProblem[] = [];
  const error = (p: Omit<TrackProblem, 'level'>) => problems.push({ level: 'error', ...p });
  const warn = (p: Omit<TrackProblem, 'level'>) => problems.push({ level: 'warning', ...p });

  map = raceMap(map, track);
  const field: FieldMap = options.structures?.length ? { ...map, structures: [...map.structures, ...options.structures] } : map;
  const structures = mapStructures(field);
  const bare = fieldWorld(field);
  const byId = new Map(track.gates.map((g) => [g.id, g]));
  const solidsOf = new Map<Structure, string>();
  if (track.solidGates) {
    for (const g of track.gates) {
      for (const s of gateSolids(g, bare.heightAt(g.position[0], g.position[2]))) solidsOf.set(s, g.id);
    }
  }
  const world = fieldWorld(field, field.trees, [...solidsOf.keys()]);
  const out = touch();
  const solidAt = (p: Vec3) => world.touchAt(p, out).depth > 0;

  /** What a point is inside of; null when it is free. */
  const hitAt = (p: Vec3): Hit | null => {
    if (!solidAt(p)) return null;
    const at: Vec3 = [p[0], p[1], p[2]];
    if (p[1] < heightAt(field, p[0], p[2])) return { hit: 'ground', at };
    for (const s of structures) if (insideStructure(s, p, out)) return { hit: s.kind, at };
    for (const [s, id] of solidsOf) if (insideStructure(s, p, out)) return { hit: 'gate', other: id, at };
    return { hit: 'tree', at };
  };
  const firstHit = (line: readonly Vec3[]): Hit | null => {
    for (const p of samples(line)) {
      const h = hitAt(p);
      if (h) return h;
    }
    return null;
  };

  // The flying area: gates and slots inside the area that follows the aircraft, and (a warning)
  // the ground view's.
  const area = (x: number, z: number, at: { gate?: string; slot?: string }) => {
    if (!insideField(field, x, z)) error({ code: 'outsideArea', ...at, at: [x, 0, z] });
    else if (!insideField(field, x, z, true)) warn({ code: 'outsideGroundView', ...at, at: [x, 0, z] });
  };
  for (const g of track.gates) {
    const m = gateMiddle(g);
    area(m[0], m[2], { gate: g.id });
  }
  for (const s of track.slots) area(s.position[0], s.position[2], { slot: s.id });

  // Each gate's opening: clear of the ground and of anything solid. Poles and bars by the part
  // a pilot flies through, beside the pole or just over the bar.
  for (const g of track.gates) {
    const { right, up } = gateAxes(g);
    const [u0, u1, v0, v1] = gateRegion(g);
    let us: number[], vs: number[];
    if (g.kind === 'pole') {
      const side = Math.sign(u0 + u1);
      us = [0.5, 1.5, 3].map((u) => u * side);
      vs = [0.1, 0.5, 0.9].map((f) => f * g.height);
    } else if (g.kind === 'bar' && g.side !== 'below') {
      us = [-0.45, 0, 0.45].map((f) => f * g.width);
      vs = [0.5, 1.5, 3].map((v) => v0 + v);
    } else {
      const w = Math.min(u1 - u0, g.kind === 'bar' ? g.width : Infinity);
      const ring = g.kind === 'ring' ? 0.7 : 0.9; // inside a ring's circle
      us = spread(w * ring, 0.5);
      vs = spread((v1 - v0) * ring, 0.25).map((v) => (v0 + v1) / 2 + v);
    }
    let found = false;
    for (const u of us) {
      for (const v of vs) {
        if (found) break;
        const p: Vec3 = [g.position[0] + right[0] * u + up[0] * v, g.position[1] + right[1] * u + up[1] * v, g.position[2] + right[2] * u + up[2] * v];
        const h = hitAt(p);
        if (!h) continue;
        found = true;
        if (h.hit === 'ground') error({ code: 'buried', gate: g.id, at: h.at, value: heightAt(field, p[0], p[2]) - p[1] });
        else error({ code: 'inSolid', gate: g.id, hit: h.hit, other: h.other, at: h.at });
      }
    }
    // Its frame: clear of the map's structures above what it stands on (posts go into the ground, or a deck).
    const stands = bare.heightAt(g.position[0], g.position[2]);
    const floor = stands <= g.position[1] + BASE_SINK ? stands : -Infinity;
    for (const [box, id] of solidsOf) {
      if (found || id !== g.id) continue;
      const { bottom = -1, heading = 0 } = box;
      const long = gateAxes({ ...box, heading }).up;
      for (const v of spread(box.top - bottom, 0.25)) {
        const p: Vec3 = [box.x + long[0] * v, (bottom + box.top) / 2 + long[1] * v, box.z + long[2] * v];
        if (p[1] < Math.max(floor, heightAt(field, p[0], p[2])) + BASE_SINK) continue;
        const s = structures.find((o) => insideStructure(o, p, out));
        if (s) { error({ code: 'inSolid', gate: g.id, hit: s.kind, at: p }); found = true; break; }
      }
    }
    // Its base: on the surface, not under it (a gate stands on the ground, a roof or a deck).
    if (!found && g.kind !== 'ring' && !(Math.abs(g.pitch ?? 0) > 1e-3)) {
      const sink = heightAt(field, g.position[0], g.position[2]) - g.position[1];
      if (sink > BASE_SINK) error({ code: 'buried', gate: g.id, at: g.position, value: sink });
    }
  }

  // The line: from the first slot, through every gate's middle along its way, LEAD before and
  // after, joined by the first clear leg of: straight, climbing over, stepping to a side.
  const steps = track.sequence;
  const gates = steps.map((s) => byId.get(s.gate)!);
  const counted = countedSteps(track);
  const n = steps.length;
  const slot = track.slots[0];
  const surface = world.heightAt(slot.position[0], slot.position[2]);
  const start: Vec3 = [slot.position[0], surface + Math.max(0.5, slot.agl ?? 0), slot.position[2]];
  const circuit = track.layout === 'circuit';

  /** A leg's crossings that the runner would count against the course: step i flown early or missed, step i + 1 flown. */
  const legCounts = (leg: readonly Vec3[], i: number) => {
    const j = (i + 1) % n;
    const pts = samples(leg);
    for (let k = 1; k < pts.length; k++) {
      for (const [s, forgiving] of [[i, true], [j, false]] as const) {
        if (s === j && (gates[j] === gates[i] || (!circuit && i + 1 >= n))) continue;
        if (!counted.includes(s)) continue; // a waypoint: crossing it early changes nothing
        const step = steps[s];
        const c = gateCrossing(pts[k - 1], pts[k], gates[s], { forgiving, reverse: step.reverse })
          ?? (step.twoWay ? gateCrossing(pts[k - 1], pts[k], gates[s], { forgiving, reverse: true }) : null);
        if (c) return true;
      }
    }
    return false;
  };

  const ways = steps.map((s, i) => {
    const before = i > 0 ? gateMiddle(gates[i - 1]) : circuit ? gateMiddle(gates[n - 1]) : start;
    return direction(gates[i], s, before);
  });
  const middles = gates.map(gateMiddle);
  const entry = (i: number) => along(middles[i], ways[i], -LEAD);
  const exit = (i: number) => along(middles[i], ways[i], LEAD);

  for (let i = 0; i < n; i++) {
    const through = [entry(i), middles[i], exit(i)];
    const h = firstHit(through);
    if (h) error({ code: 'blockedGate', gate: gates[i].id, step: i, hit: h.hit, other: h.other, at: h.at });
  }

  /** The leg from `from` to step i's entry: the first clear one, or the straight one if none is. */
  const leg = (from: Vec3, i: number, fromGate?: string): Vec3[] => {
    const to = entry(i);
    const straight = [from, to];
    const blocked = firstHit(straight);
    if (!blocked && !legCounts(straight, i)) return straight;
    const top = Math.max(from[1], to[1]);
    const dx = to[0] - from[0], dz = to[2] - from[2];
    const len = Math.hypot(dx, dz) || 1;
    const mid: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
    const candidates: Vec3[][] = [
      ...CLIMBS.map((c): Vec3[] => [from, [from[0], top + c, from[2]], [to[0], top + c, to[2]], to]),
      ...SIDESTEPS.flatMap((d) => [1, -1].map((side): Vec3[] =>
        [from, [mid[0] - dz / len * d * side, mid[1], mid[2] + dx / len * d * side], to])),
    ];
    for (const c of candidates) {
      if (!firstHit(c) && !legCounts(c, i)) {
        if (blocked) warn({ code: 'detour', gate: gates[i].id, step: i, other: fromGate, hit: blocked.hit, at: blocked.at });
        return c;
      }
    }
    error({ code: 'unreachable', gate: gates[i].id, step: i, other: fromGate, hit: blocked?.hit, at: blocked?.at });
    return straight;
  };

  const path: Vec3[] = [start];
  const add = (points: readonly Vec3[]) => { for (const p of points) path.push(p); };
  const fly = (i: number) => add([middles[i], exit(i)]);
  add(leg(start, 0).slice(1));
  fly(0);
  const legs = steps.map((_, i) => (i === 0 ? (circuit ? leg(exit(n - 1), 0, gates[n - 1].id) : []) : leg(exit(i - 1), i, gates[i - 1].id)));
  const laps = Math.max(1, lapsToFly(track));
  for (let lap = 0; lap < laps; lap++) {
    for (let i = 1; i < n; i++) { add(legs[i].slice(1)); fly(i); }
    if (circuit) { add(legs[0].slice(1)); fly(0); }
  }

  // Fly it with the race runner: every step counted in order, none missed, the run complete.
  const runner = new RaceRunner(track, () => 0);
  const events: RaceEvent[] = [];
  runner.on((e) => events.push(e));
  runner.addPilot('check', 0);
  runner.start(0);
  let t = 0;
  runner.update(t, 'check', start);
  if (track.start === 'standing') { t = COUNTDOWN + STEP; runner.update(t, 'check', start); }
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1], b = path[k];
    const m = Math.max(1, Math.ceil(dist(a, b) / (SPEED * STEP)));
    for (let s = 1; s <= m; s++) {
      t += dist(a, b) / SPEED / m;
      runner.update(t, 'check', [a[0] + (b[0] - a[0]) * s / m, a[1] + (b[1] - a[1]) * s / m, a[2] + (b[2] - a[2]) * s / m]);
    }
  }
  const passed = events.filter((e) => e.type === 'gate').map((e) => e.step!);
  const missed = events.find((e) => e.type === 'missed');
  const expected = [...Array(counted.length * laps + (circuit ? 1 : 0)).keys()].map((k) => counted[k % counted.length]);
  const complete = lapsToFly(track) ? events.some((e) => e.type === 'finish') : events.some((e) => e.type === 'lap');
  if (missed || !complete || passed.join() !== expected.join()) {
    const wrong = passed.findIndex((s, k) => s !== expected[k]);
    const step = missed?.step ?? expected[wrong < 0 ? passed.length : wrong] ?? 0;
    error({ code: 'order', step, gate: steps[step].gate });
  }

  // The race area (RACING.md, "The race area"): the line, every gate and slot within the haze, and
  // inside the fly area polygon if there is one; a warning where the polygon's edge cuts a gate's
  // straight run through it.
  if (track.raceRadius !== undefined) {
    const haze = raceArea(path, track.raceRadius);
    const polygon = track.flyArea;
    const inside = (p: Vec3) => inRaceArea(haze, p[0], p[2]) && (!polygon || inPolygon(polygon, p[0], p[2]));
    for (const g of track.gates) {
      const m = gateMiddle(g);
      if (!inside(m)) error({ code: 'outsideRaceArea', gate: g.id, at: m });
    }
    for (const s of track.slots) if (!inside(s.position)) error({ code: 'outsideRaceArea', slot: s.id, at: s.position });
    const strayed = samples(path).find((p) => !inside(p));
    if (strayed) error({ code: 'outsideRaceArea', at: [strayed[0], strayed[1], strayed[2]] });
    if (polygon) {
      for (let i = 0; i < n; i++) {
        const a: Flat = [entry(i)[0], entry(i)[2]], b: Flat = [exit(i)[0], exit(i)[2]];
        const cut = polygon.some((c, k) => segmentsCross(a, b, c, polygon[(k + 1) % polygon.length]));
        if (cut) warn({ code: 'flyAreaCutsRunUp', gate: gates[i].id, step: i, at: middles[i] });
      }
    }
  }

  // The room under decks along the line: from the deck's underside down to what is under the line.
  let clearance = Infinity;
  let under: { s: Structure; at: Vec3 } | undefined;
  const decks = structures.filter((s) => s.bottom !== undefined && s.bottom > heightAt(field, s.x, s.z) + DECK);
  if (decks.length) {
    for (const p of samples(path)) {
      for (const d of decks) {
        const underside = bottomAt(d, p[0], p[2]);
        if (!(p[1] < underside)) continue;
        let below = heightAt(field, p[0], p[2]);
        for (const o of structures) {
          const top = o === d ? NaN : topAt(o, p[0], p[2]);
          if (top <= p[1] && top > below) below = top;
        }
        const room = underside - below;
        if (room < clearance) { clearance = room; under = { s: d, at: [p[0], p[1], p[2]] }; }
      }
    }
  }
  const gateOpening = trackOpening(track);
  if (under && clearance < gateOpening) warn({ code: 'lowClearance', hit: under.s.kind, at: under.at, value: clearance });
  const opening = Math.min(gateOpening, clearance);
  const racers = AIRCRAFT.filter((a) => isFlyable(a) && offeredIn(a, 'race') && a.span * FIT_CLEARANCE <= opening);
  if (!racers.length) error({ code: 'noAircraft', value: opening });

  // Start slots: apart by the widest aircraft that may race, not inside a gate, not under a deck.
  const gap = Math.max(MIN_SLOT_GAP, ...racers.map((a) => a.span * FIT_CLEARANCE));
  track.slots.forEach((s, i) => {
    for (const o of track.slots.slice(i + 1)) {
      const d = Math.hypot(o.position[0] - s.position[0], o.position[2] - s.position[2]);
      if (d < gap) error({ code: 'slotsTooClose', slot: s.id, other: o.id, value: d });
    }
    const [x, , z] = s.position;
    const ground = world.heightAt(x, z);
    for (const lift of [0.05, 0.5, 1]) {
      const h = hitAt([x, ground + Math.max(lift, s.agl ?? 0), z]);
      if (h?.hit === 'gate') { error({ code: 'slotInGate', slot: s.id, other: h.other, at: h.at }); break; }
    }
    if (decks.some((d) => !Number.isNaN(topAt(d, x, z)))) warn({ code: 'slotOnDeck', slot: s.id, at: [x, ground, z] });
  });

  if (circuit && gates[0].kind !== 'startFinish') warn({ code: 'noStartFinish', gate: gates[0].id, step: 0 });

  return {
    problems,
    ok: !problems.some((p) => p.level === 'error'),
    path,
    clearance,
    opening,
    fits: racers.map((a) => a.id),
  };
}

