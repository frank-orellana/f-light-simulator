// Where an airliner stands at each gate of an airport: one rule for every airport, from what
// OpenStreetMap has everywhere (the gates' places, the buildings and the taxiways). It stands with
// its nose to the terminal's wall, square to it, with room for the passenger bridge, on the apron
// where the map has one, clear of buildings, streets, taxiways and the next aircraft. A gate with no
// such room stays empty.
import type { WorldGate } from './simCore.ts';

type XY = readonly [number, number];
export type GateStand = NonNullable<WorldGate['stand']>;
export interface StandGround {
  gates: readonly XY[];
  /** Outlines, m, either way round. */
  buildings: readonly (readonly XY[])[];
  /** What the map does not have but a scan does: the passenger bridges. No aircraft stands in one, and none is a wall to park at. */
  bridges?: readonly (readonly XY[])[];
  taxiways: readonly (readonly XY[])[];
  aprons: readonly (readonly XY[])[];
  /** Streets of the public, not the airport's own service roads. */
  streets: readonly (readonly XY[])[];
  /** No part of an aircraft stands outside: the next tile knows nothing of it. */
  within: { x0: number; z0: number; x1: number; z1: number };
}
interface Stand { x: number; z: number; heading: number; size: GateStand['size'] }

/** Each size's length and span, how thick its wings are from front to back, and how far its nose is from the wall, m. */
const SIZES: Record<GateStand['size'], { length: number; span: number; chord: number; nose: number }> = {
  narrow: { length: 39.5, span: 35.8, chord: 13, nose: 8 },
  regional: { length: 31, span: 26, chord: 9, nose: 7 },
  wide: { length: 63, span: 60, chord: 24, nose: 10 },
};
const BODY = 4;
/** Room round an aircraft, m: to walls, to the next one, from its middle line's boxes to a taxiway's middle, and to a passenger bridge. */
const WALL = 2, APART = 3, TAXI = 9, BRIDGE = 0.5;
/** What is farther from a gate than this has no say in its stand, m. */
const AROUND = 130;
/** A wide one needs the next gate this far off, m. */
const WIDE_APART = 45;
/** Rather a farther wall than a jog in one shorter than this, m. */
const WALL_LONG = 20;
/** How far a gate's wall may be from the gate's own point, m, and how far along that wall the aircraft may move. */
const NEAR = 45, ALONG = 14, STEP = 3.5;

interface Box { x: number; z: number; sin: number; cos: number; halfLong: number; halfWide: number }
/** Fuselage and wings: x, z is the middle of its length, heading where its nose points. */
function boxes({ x, z, heading, size }: Stand, grow: number): Box[] {
  const s = SIZES[size], sin = Math.sin(heading), cos = Math.cos(heading);
  return [
    { x, z, sin, cos, halfLong: s.length / 2 + grow, halfWide: BODY / 2 + grow },
    { x: x - sin * s.length * 0.04, z: z - cos * s.length * 0.04, sin, cos, halfLong: s.chord / 2 + grow, halfWide: s.span / 2 + grow },
  ];
}
const cornersOf = (b: Box): XY[] => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([l, w]) => [
  b.x + b.sin * l * b.halfLong + b.cos * w * b.halfWide, b.z + b.cos * l * b.halfLong - b.sin * w * b.halfWide]);

/** Whether a line comes into a box. */
function crosses(b: Box, [ax, az]: XY, [cx, cz]: XY): boolean {
  const l0 = (ax - b.x) * b.sin + (az - b.z) * b.cos, w0 = (ax - b.x) * b.cos - (az - b.z) * b.sin;
  const dl = (cx - ax) * b.sin + (cz - az) * b.cos, dw = (cx - ax) * b.cos - (cz - az) * b.sin;
  let from = 0, to = 1;
  for (const [p, q] of [[-dl, l0 + b.halfLong], [dl, b.halfLong - l0], [-dw, w0 + b.halfWide], [dw, b.halfWide - w0]]) {
    if (p === 0) { if (q < 0) return false; } else if (p < 0) from = Math.max(from, q / p); else to = Math.min(to, q / p);
  }
  return from < to;
}
function inside(ring: readonly XY[], x: number, z: number) {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j];
    if ((b > z) !== (d > z) && x < (c - a) * (z - b) / (d - b) + a) is = !is;
  }
  return is;
}
const meet = (b: Box, line: readonly XY[], closed: boolean) => {
  for (let i = closed ? 0 : 1, j = closed ? line.length - 1 : 0; i < line.length; j = i++) if (crosses(b, line[j], line[i])) return true;
  return false;
};
const apart = (a: Stand, b: Stand) => {
  const other = boxes(b, 0);
  return !boxes(a, APART).some((m) => other.some((o) => meet(m, cornersOf(o), true) || meet(o, cornersOf(m), true)));
};

/** Each gate's stand; undefined where there is no room for one. Metres, x east, z north. */
export function gateStands({ gates, buildings, bridges = [], taxiways, aprons, streets, within }: StandGround): (Stand | undefined)[] {
  const stands: (Stand | undefined)[] = gates.map(() => undefined);
  const spans = (lines: StandGround['buildings']) => {
    const boxed = lines.map((line) => ({
      line, x0: Math.min(...line.map((p) => p[0])), x1: Math.max(...line.map((p) => p[0])), z0: Math.min(...line.map((p) => p[1])), z1: Math.max(...line.map((p) => p[1])),
    }));
    return gates.map(([x, z]) => boxed.filter((b) => b.x0 < x + AROUND && b.x1 > x - AROUND && b.z0 < z + AROUND && b.z1 > z - AROUND).map((b) => b.line));
  };
  const near = { buildings: spans(buildings), bridges: spans(bridges), taxiways: spans(taxiways), aprons: spans(aprons), streets: spans(streets) };
  const free = (s: Stand, self: number) => {
    if (near.aprons[self].length && !near.aprons[self].some((ring) => inside(ring, s.x, s.z))) return false;
    if (boxes(s, 0).some((b) => cornersOf(b).some(([x, z]) => x < within.x0 || x > within.x1 || z < within.z0 || z > within.z1))) return false;
    const walls = boxes(s, WALL), clear = boxes(s, TAXI);
    return stands.every((o, i) => i === self || !o || Math.hypot(o.x - s.x, o.z - s.z) > AROUND || apart(s, o))
      && !walls.some((b) => near.buildings[self].some((ring) => meet(b, ring, true) || inside(ring, b.x, b.z)) || near.streets[self].some((line) => meet(b, line, false)))
      && !(near.bridges[self].length && boxes(s, BRIDGE).some((b) => near.bridges[self].some((ring) => meet(b, ring, true))))
      && !near.taxiways[self].some((line) => meet(clear[0], line, false) && meet(clear[1], line, false));
  };
  /** The walls near a gate, nearest first: the point on each and the way out of the building. */
  const wallsOf = gates.map(([x, z], g) => near.buildings[g].flatMap((ring) => ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    if (length < 6) return undefined;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / length ** 2));
    const at: XY = [a[0] + t * dx, a[1] + t * dz], away = Math.hypot(at[0] - x, at[1] - z) + Math.max(0, WALL_LONG - length);
    if (away > NEAR) return undefined;
    const flip = inside(ring, a[0] + dx / 2 - dz / length * 0.5, a[1] + dz / 2 + dx / length * 0.5) ? -1 : 1;
    return { at, away, out: [-dz / length * flip, dx / length * flip] as XY };
  })).filter((w) => w !== undefined).sort((p, q) => p.away - q.away));
  const place = (i: number, size: GateStand['size']): Stand | undefined => {
    const s = SIZES[size];
    let best: Stand | undefined, least = Infinity;
    for (const { at, away, out } of wallsOf[i]) {
      if (away >= least) break;
      for (let k = 0; k <= ALONG / STEP * 2; k++) {
        const along = Math.ceil(k / 2) * (k % 2 ? 1 : -1) * STEP, cost = away + Math.abs(along);
        if (cost >= least) break;
        const far = s.nose + s.length / 2;
        const stand = { x: at[0] + out[0] * far + out[1] * along, z: at[1] + out[1] * far - out[0] * along, heading: Math.atan2(-out[0], -out[1]), size };
        if (free(stand, i)) { best = stand; least = cost; }
      }
    }
    return best;
  };
  for (const size of ['narrow', 'regional'] as const) gates.forEach((_, i) => { stands[i] ??= place(i, size); });
  // A wide one where a narrow one stands, with that much room to spare.
  gates.forEach(([x, z], i) => {
    const alone = stands.every((o, k) => k === i || !o || Math.hypot(gates[k][0] - x, gates[k][1] - z) > WIDE_APART);
    if (alone && stands[i]?.size === 'narrow') stands[i] = place(i, 'wide') ?? stands[i];
  });
  return stands;
}
