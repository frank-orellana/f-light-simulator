// Start slots made from a track's gates (docs/todo/geodata.md, Spots; this week's plan, cloud
// lane): a grid behind the start gate, facing through it, spaced for one kind of aircraft, so a
// new race starts where it should. And the checks that keep a track's slots behind its start
// gate and facing it. Nothing here changes a track: the builder or a tool adds what it makes.
import type { SpotKind } from '../aircraft.ts';
import { SLOT_SPACING } from '../editor/checks.ts';
import type { RaceGate, RaceTrack, StartSlot } from './track.ts';

/** How one kind of aircraft lines up behind a start gate; all in metres, speed in m/s. */
export interface StartGrid {
  /** The first row's distance behind the start gate. */
  back: number;
  /** Across a row, centre to centre. */
  across: number;
  /** From one row to the next, further back. */
  rowGap: number;
  /** Slots in a row. */
  perRow: number;
  /** Flying starts (track.start 'flying'): the height above the ground and the airspeed; 0, a hover. */
  agl: number;
  speed: number;
}

/**
 * Each kind's grid. A drone's first row is 12 m back, as the town strip loop's slot is (11.8 m);
 * the others leave room for their span and their run-up.
 */
export const START_GRIDS: Record<SpotKind, StartGrid> = {
  drone: { back: 12, across: 2, rowGap: 2, perRow: 4, agl: 3, speed: 0 },
  rcHelicopter: { back: 12, across: 4, rowGap: 4, perRow: 3, agl: 3, speed: 0 },
  rcAirplane: { back: 40, across: 6, rowGap: 10, perRow: 2, agl: 20, speed: 15 },
  helicopter: { back: 60, across: 25, rowGap: 25, perRow: 2, agl: 30, speed: 20 },
  airplane: { back: 800, across: 60, rowGap: 150, perRow: 2, agl: 150, speed: 55 },
};

/** A slot may face this far from its start gate, rad, and still count as facing it. */
export const FACING_TOLERANCE = Math.PI / 3;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const mm = (v: number) => Math.round(v * 1000) / 1000 + 0;

/** The course's first gate and the heading it is flown through (a reversed step turns it round). */
export function startGate(track: RaceTrack): { gate: RaceGate; heading: number; twoWay: boolean } {
  const step = track.sequence[0];
  const gate = step && track.gates.find((g) => g.id === step.gate);
  if (!gate) throw new Error(`${track.id}: the course has no first gate`);
  return { gate, heading: wrap(gate.heading + (step.reverse && !step.twoWay ? Math.PI : 0)), twoWay: !!step.twoWay };
}

/**
 * count slots for one kind of aircraft behind the start gate, facing through it: rows of
 * perRow centred on the gate, the first `back` metres behind it. Flying starts get the kind's
 * agl and speed. Ids follow the track's own ('s2', 's3'…); the track itself is not changed.
 */
export function slotsFromGates(track: RaceTrack, kind: SpotKind, count = START_GRIDS[kind].perRow): StartSlot[] {
  const grid = START_GRIDS[kind];
  if (!grid) throw new Error(`no aircraft kind ${String(kind)}`);
  if (!(Number.isInteger(count) && count >= 1)) throw new Error(`count: a whole number from 1, not ${count}`);
  if (grid.across < SLOT_SPACING || grid.rowGap < SLOT_SPACING) throw new Error(`${kind}: slots under ${SLOT_SPACING} m apart`);
  const { gate, heading } = startGate(track);
  const fx = Math.sin(heading), fz = Math.cos(heading); // forward, through the gate
  const rx = fz, rz = -fx; // to the right of forward
  const taken = new Set(track.slots.map((s) => s.id));
  let n = 1;
  const nextId = () => {
    while (taken.has(`s${n}`)) n++;
    taken.add(`s${n}`);
    return `s${n}`;
  };
  const slots: StartSlot[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / grid.perRow);
    const inRow = Math.min(grid.perRow, count - row * grid.perRow);
    const side = (i % grid.perRow - (inRow - 1) / 2) * grid.across;
    const back = grid.back + row * grid.rowGap;
    slots.push({
      id: nextId(),
      position: [mm(gate.position[0] - fx * back + rx * side), 0, mm(gate.position[2] - fz * back + rz * side)],
      heading: mm(heading),
      ...(track.start === 'flying' ? { agl: grid.agl, ...(grid.speed > 0 ? { speed: grid.speed } : {}) } : {}),
    });
  }
  return slots;
}

/** slotPastStart: level with the start gate or beyond it. slotFacingAway: not facing the start gate. */
export type StartSpotIssueCode = 'slotPastStart' | 'slotFacingAway';
export interface StartSpotIssue { code: StartSpotIssueCode; slot: string }

/**
 * Whether each slot starts where it should: behind the start gate (either side, for a two-way
 * one) and facing it within FACING_TOLERANCE. Ground positions only (x and z).
 */
export function startSpotIssues(track: RaceTrack): StartSpotIssue[] {
  const { gate, heading, twoWay } = startGate(track);
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const issues: StartSpotIssue[] = [];
  for (const s of track.slots) {
    const dx = gate.position[0] - s.position[0], dz = gate.position[2] - s.position[2];
    if (!twoWay && dx * fx + dz * fz <= 0) issues.push({ code: 'slotPastStart', slot: s.id });
    if (Math.hypot(dx, dz) > 0 && Math.abs(wrap(Math.atan2(dx, dz) - s.heading)) > FACING_TOLERANCE) {
      issues.push({ code: 'slotFacingAway', slot: s.id });
    }
  }
  return issues;
}
