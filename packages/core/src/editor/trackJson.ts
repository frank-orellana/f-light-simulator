// A track as its file (packages/core/src/data/tracks/*.json): the fields in a fixed order, a
// gate, step list or slot to a line, numbers rounded, so a saved track diffs well in review.
import type { RaceGate, RaceTrack, StartSlot } from '../race/track.ts';

/** Positions to the millimetre, angles to about 1e-7 rad. */
const metres = (v: number) => Math.round(v * 1000) / 1000 + 0;
const radians = (v: number) => Math.round(v * 1e7) / 1e7 + 0;

const GATE_KEYS: readonly (keyof RaceGate)[] = [
  'id', 'kind', 'look', 'position', 'heading', 'pitch', 'roll', 'width', 'height', 'side', 'reach', 'extend', 'required',
];
const SLOT_KEYS: readonly (keyof StartSlot)[] = ['id', 'position', 'heading', 'agl', 'speed', 'pilot'];
const ANGLES = new Set(['heading', 'pitch', 'roll']);

function line<T extends object>(item: T, keys: readonly (keyof T)[]): string {
  const parts: string[] = [];
  for (const k of keys) {
    let v = item[k] as unknown;
    if (v === undefined) continue;
    if (Array.isArray(v)) v = v.map((n) => metres(n as number));
    else if (typeof v === 'number') v = ANGLES.has(k as string) ? radians(v) : metres(v);
    parts.push(`${JSON.stringify(k)}: ${JSON.stringify(v).replace(/,/g, ', ')}`);
  }
  return `{ ${parts.join(', ')} }`;
}

export function trackToJson(track: RaceTrack): string {
  const out: string[] = [];
  const field = (k: string, v: unknown) => { if (v !== undefined) out.push(`  ${JSON.stringify(k)}: ${String(v)}`); };
  const plain = (v: unknown) => (v === undefined ? undefined : JSON.stringify(v).replace(/,/g, ', '));
  field('version', plain(track.version));
  field('id', plain(track.id));
  field('map', plain(track.map));
  field('layout', plain(track.layout));
  field('format', plain(track.format));
  field('laps', plain(track.laps));
  field('start', plain(track.start));
  field('gates', `[\n${track.gates.map((g) => `    ${line(g, GATE_KEYS)}`).join(',\n')}\n  ]`);
  const steps = track.sequence.map((step) => line(step, ['gate', 'twoWay', 'reverse']));
  field('sequence', '[\n    ' + steps.join(', ') + '\n  ]');
  field('slots', `[\n${track.slots.map((s) => `    ${line(s, SLOT_KEYS)}`).join(',\n')}\n  ]`);
  field('missedGate', plain(track.missedGate));
  if (track.missedGate === 'penalty' || track.penaltySeconds !== 2) field('penaltySeconds', plain(track.penaltySeconds));
  field('crash', plain(track.crash));
  field('solidGates', plain(track.solidGates));
  field('guide', plain(track.guide));
  field('suggested', plain(track.suggested));
  field('raceRadius', plain(track.raceRadius));
  field('flyArea', track.flyArea && plain(track.flyArea.map(([x, z]) => [metres(x), metres(z)])));
  field('outsideCountdown', plain(track.outsideCountdown));
  if (track.scenery) field('scenery', JSON.stringify(track.scenery, null, 2).replaceAll('\n', '\n  '));
  return `{\n${out.join(',\n')}\n}\n`;
}
