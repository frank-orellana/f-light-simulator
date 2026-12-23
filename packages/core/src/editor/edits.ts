// Track edits for the track builder (docs/RACING.md, "Track builder"): pure operations that
// return a new track and never change the one given, so undo is keeping the old ones
// (editor/history.ts). The map editor and a shared editing session later use the same kind of edits.
import { gateAxes, type GateKind } from '../gates.ts';
import type { Vec3 } from '../math.ts';
import type { Surfaces } from './levels.ts';
import { OBJECTS_VERSION, type MapObject } from '../props.ts';
import type { CourseStep, RaceGate, RaceTrack, StartSlot } from '../race/track.ts';

/** A new gate of each kind: sizes from RACING.md's table ("Kinds"). */
export const GATE_DEFAULTS: Record<GateKind, Pick<RaceGate, 'width' | 'height' | 'side' | 'reach'>> = {
  square: { width: 1.5, height: 1.5 },
  arch: { width: 10, height: 20 },
  ring: { width: 1.5, height: 1.5 },
  pole: { width: 0, height: 3, side: 'right', reach: 30 },
  bar: { width: 3, height: 1, side: 'above', reach: 20 },
  checkpoint: { width: 20, height: 10 },
  startFinish: { width: 3, height: 2 },
};

/** The track's settings, as the builder's panel edits them. */
export type TrackSettings = Pick<RaceTrack,
  'id' | 'map' | 'layout' | 'format' | 'laps' | 'start' | 'missedGate' | 'penaltySeconds' | 'crash' | 'solidGates' | 'guide' | 'suggested'>;

/** A gate's fields an edit may change (not its id). */
export type GatePatch = Partial<Omit<RaceGate, 'id'>>;

/** The first unused id `prefix` + n (g1, g2…; s1, s2…). */
export function nextId(used: Iterable<string>, prefix: string): string {
  const taken = new Set(used);
  for (let n = 1; ; n++) if (!taken.has(`${prefix}${n}`)) return `${prefix}${n}`;
}

/** An empty track on a map: one start/finish ahead of one slot, ready to build on. */
export function newTrack(id: string, map: string, at: Vec3 = [0, 0, 0], heading = 0): RaceTrack {
  const ahead = (d: number): Vec3 => [at[0] + Math.sin(heading) * d, at[1], at[2] + Math.cos(heading) * d];
  return {
    version: 1, id, map, layout: 'circuit', format: 'laps', laps: 3, start: 'standing',
    gates: [{ id: 'sf', kind: 'startFinish', position: ahead(10), heading, ...GATE_DEFAULTS.startFinish }],
    sequence: [{ gate: 'sf' }],
    slots: [{ id: 's1', position: at, heading }],
    missedGate: 'mustPass', penaltySeconds: 2, crash: 'lastGate', solidGates: true, guide: 'ahead',
  };
}

/**
 * Adds a gate of this kind and puts it in the course after step `afterStep` (default: the
 * end). A start/finish goes first on a circuit and is called 'sf' when free.
 */
export function addGate(
  track: RaceTrack, kind: GateKind, position: Vec3, heading: number, afterStep = track.sequence.length - 1,
): { track: RaceTrack; id: string } {
  const ids = track.gates.map((g) => g.id);
  const id = kind === 'startFinish' && !ids.includes('sf') ? 'sf' : nextId(ids, 'g');
  const gate: RaceGate = { id, kind, position: [...position], heading: wrapAngle(heading), ...GATE_DEFAULTS[kind] };
  const at = kind === 'startFinish' && track.layout === 'circuit' ? 0 : clampIndex(afterStep + 1, track.sequence.length + 1);
  return { track: { ...track, gates: [...track.gates, gate], sequence: insert(track.sequence, at, { gate: id }) }, id };
}

/** Changes a gate's fields; an undefined value removes an optional one (side, reach…). */
export function updateGate(track: RaceTrack, id: string, patch: GatePatch): RaceTrack {
  if (!track.gates.some((g) => g.id === id)) return track;
  return {
    ...track,
    gates: track.gates.map((g) => {
      if (g.id !== id) return g;
      const next: RaceGate = { ...g, ...patch, id };
      if (patch.heading !== undefined) next.heading = wrapAngle(patch.heading);
      if (patch.position) next.position = [...patch.position];
      for (const k of Object.keys(next) as (keyof RaceGate)[]) if (next[k] === undefined) delete next[k];
      return next;
    }),
  };
}

/** Removes a gate and every course step through it. */
export function removeGate(track: RaceTrack, id: string): RaceTrack {
  return { ...track, gates: track.gates.filter((g) => g.id !== id), sequence: track.sequence.filter((s) => s.gate !== id) };
}

/** A copy of a gate, `offset` away, flown right after the original (its last step). */
export function duplicateGate(track: RaceTrack, id: string, offset: Vec3): { track: RaceTrack; id: string } {
  const gate = track.gates.find((g) => g.id === id);
  if (!gate) return { track, id };
  const copyId = nextId(track.gates.map((g) => g.id), 'g');
  const copy: RaceGate = {
    ...gate, id: copyId, kind: gate.kind === 'startFinish' ? 'square' : gate.kind,
    position: [gate.position[0] + offset[0], gate.position[1] + offset[1], gate.position[2] + offset[2]],
  };
  const last = track.sequence.map((s) => s.gate).lastIndexOf(id);
  const at = last < 0 ? track.sequence.length : last + 1;
  return { track: { ...track, gates: [...track.gates, copy], sequence: insert(track.sequence, at, { gate: copyId }) }, id: copyId };
}

/**
 * Adds a copy of a gate (this track's or another's) at position, facing heading: its kind, size,
 * tilt and pass rules, with a new id, after a chosen step. A start/finish becomes a square when
 * the track already has one.
 */
export function pasteGate(
  track: RaceTrack, gate: RaceGate, position: Vec3, heading: number, afterStep?: number,
): { track: RaceTrack; id: string } {
  const hasFinish = track.gates.some((g) => g.kind === 'startFinish');
  const kind = gate.kind === 'startFinish' && hasFinish ? 'square' : gate.kind;
  const res = addGate(track, kind, position, heading, afterStep);
  const { id: _, kind: _k, position: _p, heading: _h, ...rest } = gate;
  return { track: updateGate(res.track, res.id, rest), id: res.id };
}

/** Rounds a position to the builder's grid (step m) across the ground; height as given. */
export const snapToGrid = (p: Vec3, step: number): Vec3 =>
  [Math.round(p[0] / step) * step, p[1], Math.round(p[2] / step) * step];

/** Adds a step through a gate already on the track (a gate flown twice), at index `at`. */
export function addStep(track: RaceTrack, gate: string, at = track.sequence.length): RaceTrack {
  if (!track.gates.some((g) => g.id === gate)) return track;
  return { ...track, sequence: insert(track.sequence, clampIndex(at, track.sequence.length + 1), { gate }) };
}

export function removeStep(track: RaceTrack, index: number): RaceTrack {
  if (index < 0 || index >= track.sequence.length) return track;
  return { ...track, sequence: track.sequence.filter((_, i) => i !== index) };
}

/** Moves a step from one place in the course to another. */
export function moveStep(track: RaceTrack, from: number, to: number): RaceTrack {
  const n = track.sequence.length;
  if (from < 0 || from >= n || from === to) return track;
  const sequence = [...track.sequence];
  const [step] = sequence.splice(from, 1);
  sequence.splice(clampIndex(to, n), 0, step);
  return { ...track, sequence };
}

/** Flies a step's gate the other way (against its heading), or back. A two-way step stays as it is. */
export function reverseStep(track: RaceTrack, index: number): RaceTrack {
  if (index < 0 || index >= track.sequence.length || track.sequence[index].twoWay) return track;
  return {
    ...track,
    sequence: track.sequence.map((s, i) => {
      if (i !== index) return s;
      const { reverse, ...rest } = s;
      return reverse ? rest : { ...rest, reverse: true };
    }),
  };
}

/** Replaces the guide points on the leg arriving at this step. */
export function setWaypoints(track: RaceTrack, index: number, waypoints: Vec3[]): RaceTrack {
  if (!track.sequence[index]) return track;
  return {
    ...track,
    sequence: track.sequence.map((step, i) => {
      if (i !== index) return step;
      const { waypoints: _previous, ...rest } = step;
      return waypoints.length ? { ...rest, waypoints } : rest;
    }),
  };
}

export function addSlot(track: RaceTrack, position: Vec3, heading: number): { track: RaceTrack; id: string } {
  const id = nextId(track.slots.map((s) => s.id), 's');
  return { track: { ...track, slots: [...track.slots, { id, position: [...position], heading: wrapAngle(heading) }] }, id };
}

export function updateSlot(track: RaceTrack, id: string, patch: Partial<Omit<StartSlot, 'id'>>): RaceTrack {
  if (!track.slots.some((s) => s.id === id)) return track;
  return {
    ...track,
    slots: track.slots.map((s) => {
      if (s.id !== id) return s;
      const next: StartSlot = { ...s, ...patch, id };
      if (patch.heading !== undefined) next.heading = wrapAngle(patch.heading);
      if (patch.position) next.position = [...patch.position];
      for (const k of Object.keys(next) as (keyof StartSlot)[]) if (next[k] === undefined) delete next[k];
      return next;
    }),
  };
}

export function removeSlot(track: RaceTrack, id: string): RaceTrack {
  return { ...track, slots: track.slots.filter((s) => s.id !== id) };
}

/** The race-only objects (RaceTrack.scenery): with none, and no roads, the track keeps no scenery at all. */
function setObjects(track: RaceTrack, objects: MapObject[]): RaceTrack {
  const roads = track.scenery?.roads ?? [];
  if (objects.length || roads.length) return { ...track, scenery: { version: OBJECTS_VERSION, map: track.map, objects, roads } };
  const { scenery: _, ...rest } = track;
  return rest;
}

/** Adds an object only this race has, of a catalogue kind (props.ts), standing at position. */
export function addObject(track: RaceTrack, kind: string, position: Vec3, heading: number): { track: RaceTrack; id: string } {
  const objects = track.scenery?.objects ?? [];
  const id = nextId([...objects, ...(track.scenery?.roads ?? [])].map((o) => o.id), 'o');
  return { track: setObjects(track, [...objects, { id, kind, position: [...position], heading: wrapAngle(heading) }]), id };
}

/** Changes an object's fields; no tilt and a scale of 1 are left out, as the file has them. */
export function updateObject(track: RaceTrack, id: string, patch: Partial<Omit<MapObject, 'id'>>): RaceTrack {
  const objects = track.scenery?.objects ?? [];
  if (!objects.some((o) => o.id === id)) return track;
  return setObjects(track, objects.map((o) => {
    if (o.id !== id) return o;
    const next: MapObject = { ...o, ...patch, id };
    next.heading = wrapAngle(next.heading);
    if (!next.pitch) delete next.pitch;
    if (!next.roll) delete next.roll;
    if (next.scale === undefined || next.scale === 1) delete next.scale;
    if (!next.bend) delete next.bend;
    return next;
  }));
}

/** A copy of an object, `offset` away, with its tilt and scale. */
export function duplicateObject(track: RaceTrack, id: string, offset: Vec3): { track: RaceTrack; id: string } {
  const from = track.scenery?.objects.find((o) => o.id === id);
  if (!from) return { track, id };
  const { id: _, kind, position: p, heading, ...rest } = from;
  const res = addObject(track, kind, [p[0] + offset[0], p[1] + offset[1], p[2] + offset[2]], heading);
  return { track: updateObject(res.track, res.id, rest), id: res.id };
}

/** A gate, start slot or race-only object, as the builder picks them; several picked move and go together. */
export interface ItemRef { type: 'gate' | 'slot' | 'object'; id: string }

/** An object tilted within this of the slope under it, rad, was laid on it. */
const SAME_TILT = Math.PI / 180;

/**
 * Moves gates, slots and race-only objects together, as one: each is turned `turn` rad about `pivot` across the
 * ground (its heading turns as much), then moved by `delta`. A gate or object that stood on
 * a surface follows it when the move is level: up a ramp, over a bump. An object laid on a slope
 * (tilted as it is) is laid on the slope where it ends; an upright one stays upright. Slots keep
 * y 0 (the surface is used).
 * Positions are rounded to the millimetre.
 */
export function moveItems(
  track: RaceTrack, items: readonly ItemRef[], delta: Vec3, turn = 0, pivot: Vec3 = [0, 0, 0],
  surfaces?: Pick<Surfaces, 'follow' | 'tiltAt'>,
): RaceTrack {
  const gates = new Set(items.filter((i) => i.type === 'gate').map((i) => i.id));
  const slots = new Set(items.filter((i) => i.type === 'slot').map((i) => i.id));
  const objects = new Set(items.filter((i) => i.type === 'object').map((i) => i.id));
  if (!gates.size && !slots.size && !objects.size) return track;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  const mm = (v: number) => Math.round(v * 1000) / 1000;
  // Heading 0 is +z, turning towards +x: an offset turns the same way.
  const across = (p: Vec3): [number, number] => {
    const dx = p[0] - pivot[0], dz = p[2] - pivot[2];
    return [pivot[0] + dx * cos + dz * sin + delta[0], pivot[2] - dx * sin + dz * cos + delta[2]];
  };
  const moved = <T extends { position: Vec3; heading: number }>(item: T): T => {
    const [x, z] = across(item.position);
    const surface = Math.abs(delta[1]) < 1e-6 ? surfaces?.follow(item.position, x, z) : undefined;
    return { ...item, position: [mm(x), mm(surface ?? item.position[1] + delta[1]), mm(z)], heading: wrapAngle(item.heading + turn) };
  };
  const laid = (o: MapObject): MapObject => {
    const next = moved(o);
    if (!surfaces || (!o.pitch && !o.roll)) return next;
    const was = surfaces.tiltAt(o.position, o.heading);
    if (Math.hypot(was.pitch - (o.pitch ?? 0), was.roll - (o.roll ?? 0)) > SAME_TILT) return next;
    const { pitch: _p, roll: _r, ...upright } = next;
    const { pitch, roll } = surfaces.tiltAt(next.position, next.heading);
    return { ...upright, ...(pitch ? { pitch } : {}), ...(roll ? { roll } : {}) };
  };
  const base = objects.size ? setObjects(track, (track.scenery?.objects ?? []).map((o) => (objects.has(o.id) ? laid(o) : o))) : track;
  return {
    ...base,
    gates: track.gates.map((g) => (gates.has(g.id) ? moved(g) : g)),
    slots: track.slots.map((s) => {
      if (!slots.has(s.id)) return s;
      const [x, z] = across(s.position);
      return { ...s, position: [mm(x), 0, mm(z)], heading: wrapAngle(s.heading + turn) };
    }),
  };
}

/** Removes gates (and their course steps), slots and race-only objects at once. */
export function removeItems(track: RaceTrack, items: readonly ItemRef[]): RaceTrack {
  const gates = new Set(items.filter((i) => i.type === 'gate').map((i) => i.id));
  const slots = new Set(items.filter((i) => i.type === 'slot').map((i) => i.id));
  const objects = new Set(items.filter((i) => i.type === 'object').map((i) => i.id));
  return {
    ...(objects.size ? setObjects(track, (track.scenery?.objects ?? []).filter((o) => !objects.has(o.id))) : track),
    gates: track.gates.filter((g) => !gates.has(g.id)),
    sequence: track.sequence.filter((s) => !gates.has(s.gate)),
    slots: track.slots.filter((s) => !slots.has(s.id)),
  };
}

/**
 * Changes the track's settings, keeping them consistent: a one-way run is one lap of the
 * laps format; the endless formats fly no set laps; a laps circuit flies one or more.
 */
export function setSettings(track: RaceTrack, patch: Partial<TrackSettings>): RaceTrack {
  const next: RaceTrack = { ...track, ...patch };
  if (patch.suggested !== undefined && !patch.suggested.length) delete next.suggested;
  if (next.layout === 'oneWay') {
    next.format = 'laps';
    next.laps = 1;
  } else if (next.format !== 'laps') next.laps = 0;
  else if (next.laps < 1) next.laps = patch.laps !== undefined ? 1 : 3;
  next.laps = Math.round(next.laps);
  return next;
}

/** The heading that turns a gate to face the gate after it in the course (or back to the first). */
export function headingToNext(track: RaceTrack, id: string): number | undefined {
  const steps = track.sequence;
  const i = steps.findIndex((s) => s.gate === id);
  if (i < 0 || steps.length < 2) return undefined;
  const nextIndex = i + 1 < steps.length ? i + 1 : track.layout === 'circuit' ? 0 : -1;
  if (nextIndex < 0) return undefined;
  const from = track.gates.find((g) => g.id === id)!, to = track.gates.find((g) => g.id === steps[nextIndex].gate);
  if (!to || to === from) return undefined;
  const dx = to.position[0] - from.position[0], dz = to.position[2] - from.position[2];
  return dx === 0 && dz === 0 ? undefined : Math.atan2(dx, dz);
}

/** Lets a step's gate be flown either way (a two-way step), or back to along its heading only. */
export function twoWayStep(track: RaceTrack, index: number): RaceTrack {
  if (index < 0 || index >= track.sequence.length) return track;
  return {
    ...track,
    sequence: track.sequence.map((s, i) => {
      if (i !== index) return s;
      const { reverse: _reverse, twoWay, ...rest } = s;
      return twoWay ? rest : { ...rest, twoWay: true };
    }),
  };
}

/** Whether the next gate lies behind the way this one is flown (a course that doubles back through a gate's back). */
export function nextIsBehind(track: RaceTrack, index: number): boolean {
  const steps = track.sequence;
  if (index < 0 || index >= steps.length) return false;
  const nextIndex = index + 1 < steps.length ? index + 1 : track.layout === 'circuit' ? 0 : -1;
  if (nextIndex < 0 || nextIndex === index || steps[index].twoWay) return false;
  const from = track.gates.find((g) => g.id === steps[index].gate), to = track.gates.find((g) => g.id === steps[nextIndex].gate);
  if (!from || !to || from === to) return false;
  const { normal } = gateAxes(from);
  const sign = steps[index].reverse ? -1 : 1;
  const d: Vec3 = [to.position[0] - from.position[0], to.position[1] - from.position[1], to.position[2] - from.position[2]];
  return sign * (normal[0] * d[0] + normal[1] * d[1] + normal[2] * d[2]) < 0;
}

/** An angle in -PI..PI. */
export function wrapAngle(a: number): number {
  const w = ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return w === -Math.PI ? Math.PI : w;
}

const clampIndex = (i: number, n: number) => Math.max(0, Math.min(n - 1 < 0 ? 0 : n - 1, i));
const insert = (steps: readonly CourseStep[], at: number, step: CourseStep): CourseStep[] =>
  [...steps.slice(0, at), step, ...steps.slice(at)];
