// What is wrong with a track being built (docs/RACING.md, "Track builder", Checks): a list
// the builder shows, each naming the gate, step or slot it is about. Errors stop a save;
// warnings are worth a look.
import { TrackError, parseTrack, type RaceTrack } from '../race/track.ts';
import { nextIsBehind } from './edits.ts';

export type TrackIssueCode =
  | 'invalid' // parseTrack refuses it: `detail` says why
  | 'unusedGate' // a gate no step flies through
  | 'noStartFinish' // a circuit whose first step is not a start/finish
  | 'buried' // a gate's base below the ground
  | 'outside' // a gate or slot outside the flying area
  | 'slotsTogether' // two slots under SLOT_SPACING apart
  | 'slotOffGround' // a slot floating above the ground, or sunk into it
  | 'facesAway'; // the next gate lies behind this step's way through

export interface TrackIssue {
  level: 'error' | 'warning';
  code: TrackIssueCode;
  gate?: string;
  slot?: string;
  step?: number;
  /** For 'invalid': parseTrack's problem. */
  detail?: string;
}

/** Slots closer than this, m, put aircraft on top of each other. */
export const SLOT_SPACING = 1.5;
/** A gate's base this far under the ground is buried, m (a little is a gate dug in). */
const BURIED = 0.3;
/** A slot this far above or below the ground is off it, m: aircraft start on their wheels or skids. */
export const OFF_GROUND = 0.5;

export interface CheckOptions {
  /** The surface height under a point (terrain and roofs); without it, nothing is buried. */
  groundAt?: (x: number, z: number) => number;
  /** Whether a point is in the flying area; without it, everything is. */
  inArea?: (x: number, z: number) => boolean;
}

export function checkTrack(track: RaceTrack, { groundAt, inArea }: CheckOptions = {}): TrackIssue[] {
  const issues: TrackIssue[] = [];
  try {
    parseTrack(JSON.parse(JSON.stringify(track)));
  } catch (e) {
    const problems = e instanceof TrackError ? e.problems : [String(e)];
    for (const detail of problems) issues.push({ level: 'error', code: 'invalid', detail });
  }
  const flown = new Set(track.sequence.map((s) => s.gate));
  for (const g of track.gates) {
    if (!flown.has(g.id)) issues.push({ level: 'warning', code: 'unusedGate', gate: g.id });
    const [x, y, z] = g.position;
    if (groundAt && y < groundAt(x, z) - BURIED) issues.push({ level: 'error', code: 'buried', gate: g.id });
    if (inArea && !inArea(x, z)) issues.push({ level: 'warning', code: 'outside', gate: g.id });
  }
  if (track.layout === 'circuit' && track.sequence.length) {
    const first = track.gates.find((g) => g.id === track.sequence[0].gate);
    if (first && first.kind !== 'startFinish') issues.push({ level: 'warning', code: 'noStartFinish', step: 0, gate: first.id });
  }
  track.sequence.forEach((s, i) => {
    if (nextIsBehind(track, i)) issues.push({ level: 'warning', code: 'facesAway', step: i, gate: s.gate });
  });
  track.slots.forEach((s, i) => {
    const [x, y, z] = s.position;
    if (inArea && !inArea(x, z)) issues.push({ level: 'warning', code: 'outside', slot: s.id });
    if (groundAt && Math.abs(y - groundAt(x, z)) > OFF_GROUND) issues.push({ level: 'warning', code: 'slotOffGround', slot: s.id });
    for (const o of track.slots.slice(i + 1)) {
      if (Math.hypot(s.position[0] - o.position[0], s.position[2] - o.position[2]) < SLOT_SPACING) {
        issues.push({ level: 'warning', code: 'slotsTogether', slot: o.id });
      }
    }
  });
  return issues;
}

/** Whether a track can be saved: no errors. */
export const canSave = (issues: readonly TrackIssue[]) => !issues.some((i) => i.level === 'error');
