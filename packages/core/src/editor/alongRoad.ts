// Fits kerbs, barriers and fences to a road in the track builder: each piece runs along the road's
// edge at a distance from it, stretched and bent so that its ends meet its neighbours'.
import type { Vec3 } from '../math.ts';
import { bendPoint, canBend } from '../model/bend.ts';
import { findProp, roadEdges, roadHeights, scaleOf, type MapObject, type PropKind, type RoadPiece } from '../props.ts';
import type { Surfaces } from './levels.ts';

/** Nearer than this to the road's edge, m, a piece takes the road's height and bank; farther, the ground's. */
const TOUCHING = 0.3;
/** A piece this near a surface, m, is put on it. */
const DROP = 0.5;
/** Bent less than this, rad, a piece stays straight. */
const STRAIGHT = 0.2 * Math.PI / 180;
/** How deep a piece lying on the road may sink into it where it twists, m: more would hide a kerb's lip. */
const SINK = 0.008;
/** The farthest a piece may be from a road to follow it, m. */
export const REACH = 30;

export type Fit = Pick<MapObject, 'position' | 'heading' | 'pitch' | 'roll' | 'scale' | 'bend'>;

/** The road next to an object: which side of it, and how far the object's side is from the road's edge, m. */
export interface Beside { road: RoadPiece; side: 'left' | 'right'; gap: number }

const widened = (road: RoadPiece, out: number): RoadPiece => ({
  ...road, points: road.points.map((p) => ({ ...p, width: (p.width ?? road.width ?? findProp(road.kind)?.road?.width ?? 1) + 2 * out })),
});

/** The nearest place on a line through points to p: how far, and which stretch and share of it. */
function nearest(line: readonly Vec3[], closed: boolean, p: Vec3) {
  let best = { distance: Infinity, i: 0, t: 0 };
  for (let i = 0; i < line.length - (closed ? 0 : 1); i++) {
    const a = line[i], b = line[(i + 1) % line.length], d = b.map((v, k) => v - a[k]);
    const l2 = d[0] ** 2 + d[2] ** 2;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[2] - a[2]) * d[2]) / l2)) : 0;
    // The height counts too: a road crosses itself on another level.
    const distance = Math.hypot(...a.map((v, k) => v + d[k] * t - p[k]));
    if (distance < best.distance) best = { distance, i, t };
  }
  return best;
}

const widthOf = (o: Pick<MapObject, 'scale'>, kind: PropKind) => (kind.footprint?.width ?? 0) * scaleOf(o)[0];

/** The road an object stands along: the one whose edge is nearest, within REACH. */
export function besideRoad(o: MapObject, kind: PropKind, roads: readonly RoadPiece[]): Beside | undefined {
  let best: (Beside & { distance: number }) | undefined;
  for (const road of roads) {
    const edges = roadEdges(road, findProp(road.kind));
    for (const side of ['left', 'right'] as const) {
      const line = edges[side], { distance, i, t } = nearest(line, !!road.closed, o.position);
      if (distance > REACH || (best && distance >= best.distance)) continue;
      const a = line[i], b = line[(i + 1) % line.length], dx = b[0] - a[0], dz = b[2] - a[2];
      // Out from the road: to its right on the right.
      const right = ((o.position[0] - a[0] - dx * t) * dz - (o.position[2] - a[2] - dz * t) * dx) / (Math.hypot(dx, dz) || 1);
      best = { road, side, gap: (side === 'right' ? right : -right) - widthOf(o, kind) / 2, distance };
    }
  }
  return best && { road: best.road, side: best.side, gap: best.gap };
}

/**
 * A piece lying on a road, laid on it: where the road climbs round a bend its surface twists, and one
 * laid by its ends alone would sink into it. The plane nearest to the road under it, then up until no
 * part is deeper than SINK. As it was where the road is flat under it, or little of it is on the road.
 */
function laidOn(f: Fit, width: number, length: number, heightAt: ReturnType<typeof roadHeights>): Fit {
  const c = Math.cos(f.heading), s = Math.sin(f.heading), points: Vec3[] = [], ALONG = 6, ACROSS = 3;
  for (let i = -ALONG; i <= ALONG; i++) {
    for (let k = -ACROSS; k <= ACROSS; k++) {
      const at: Vec3 = [(k / ACROSS / 2) * width, 0, (i / ALONG / 2) * length];
      const [x, , z] = f.bend ? bendPoint(at, length, f.bend) : at;
      const y = heightAt(f.position[0] + x * c + z * s, f.position[2] - x * s + z * c, f.position[1]);
      if (y !== undefined) points.push([x, y - f.position[1], z]);
    }
  }
  if (points.length < 0.7 * (2 * ALONG + 1) * (2 * ACROSS + 1)) return f;
  const under = (up: number, right: number, ahead: number) => points.map(([x, y, z]) => y - (up + right * x + ahead * z));
  const now = under(0, -Math.tan(f.roll ?? 0), Math.tan(f.pitch ?? 0));
  if (Math.max(...now.map(Math.abs)) < 0.001) return f;
  // Least squares: y = up + right x + ahead z.
  const rows = [0, 1, 2].map(() => [0, 0, 0, 0]);
  for (const [x, y, z] of points) {
    const v = [1, x, z, y];
    for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) rows[r][q] += v[r] * v[q];
  }
  for (let r = 0; r < 3; r++) {
    for (let o = 0; o < 3; o++) {
      if (o === r) continue;
      const by = rows[o][r] / rows[r][r];
      for (let q = 0; q < 4; q++) rows[o][q] -= by * rows[r][q];
    }
  }
  const [up, right, ahead] = rows.map((row, r) => row[3] / row[r]);
  const lift = Math.max(0, Math.max(...under(up, right, ahead)) - SINK);
  const pitch = Math.atan(ahead);
  return {
    ...f, pitch, roll: -Math.atan(right * Math.cos(pitch)),
    position: [f.position[0], Math.round((f.position[1] + up + lift) * 1000) / 1000, f.position[2]],
  };
}

/**
 * The object fitted to the road it is beside, and `more` pieces after it, the way it faces. gap: how far their
 * near side is from the road's edge. Fewer come back where an open road ends, a loop is full or a corner is
 * too tight for them; none, if the first does not fit.
 */
export function alongRoad(o: MapObject, kind: PropKind, { road, side, gap }: Beside, more: number, surfaces?: Pick<Surfaces, 'follow' | 'levels'>): Fit[] {
  const scale = scaleOf(o), width = widthOf(o, kind), own = kind.footprint?.length ?? 1, length = own * scale[2];
  let line = roadEdges(widened(road, gap + width / 2), findProp(road.kind))[side];
  let banks = road.points.map((p) => p.bank ?? 0);
  const start = nearest(line, !!road.closed, o.position);
  const from = line[start.i], to = line[(start.i + 1) % line.length];
  const against = (to[0] - from[0]) * Math.sin(o.heading) + (to[2] - from[2]) * Math.cos(o.heading) < 0;
  if (against) {
    line = [...line].reverse();
    banks = banks.reverse().map((b) => -b);
  }
  if (road.closed) {
    line = [...line, line[0]];
    banks = [...banks, banks[0]];
  }
  const upTo = [0];
  for (let i = 1; i < line.length; i++) upTo.push(upTo[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][2] - line[i - 1][2]));
  const total = upTo.at(-1)!;
  const at = (s: number) => {
    const v = road.closed ? ((s % total) + total) % total : s;
    let i = 1;
    while (i < line.length - 1 && upTo[i] < v) i++;
    const t = (v - upTo[i - 1]) / (upTo[i] - upTo[i - 1] || 1);
    const mix = (a: number, b: number) => a + (b - a) * t;
    return { p: line[i].map((b, k) => mix(line[i - 1][k], b)) as Vec3, bank: mix(banks[i - 1], banks[i]) };
  };
  const first = nearest(line, false, o.position);
  let middle = upTo[first.i] + (upTo[first.i + 1] - upTo[first.i]) * first.t;
  // The first of an open road's starts no earlier than the road.
  if (!road.closed) middle = Math.max(length / 2, Math.min(total - length / 2, middle));
  const touches = gap < TOUCHING;
  const over = o.position[1] - at(middle).p[1];
  let last = o.position;
  // Off the road, one that stood at the road's height or a little over the grass is put down on it.
  const under = touches ? undefined : surfaces?.levels(last[0], last[2]).filter((y) => Math.abs(y - last[1]) < DROP).at(-1);
  if (under !== undefined) last = [last[0], under, last[2]];
  const heightAt = (p: Vec3) => (touches ? p[1] : surfaces?.follow(last, p[0], p[2]) ?? p[1] + over);
  const out: Fit[] = [];
  const roadAt = gap < -width / 2 ? roadHeights(road, findProp(road.kind)) : undefined;
  const count = Math.min(more + 1, Math.floor((total + 0.01) / length));
  for (let n = 0; n < count; n++, middle += length) {
    if (!road.closed && (middle - length / 2 < -0.01 || middle + length / 2 > total + 0.01)) break;
    const a = at(middle - length / 2).p, m = at(middle), b = at(middle + length / 2).p;
    const dx = b[0] - a[0], dz = b[2] - a[2], chord = Math.hypot(dx, dz);
    if (chord < 0.01) break;
    const cx = (a[0] + b[0]) / 2, cz = (a[2] + b[2]) / 2;
    // How far the edge bulges to the left between its ends: it bends to the right by that.
    const bulge = ((m.p[2] - cz) * dx - (m.p[0] - cx) * dz) / chord;
    let bend = kind.bends ? 4 * Math.atan2(2 * bulge, chord) : 0;
    if (Math.abs(bend) < STRAIGHT) bend = 0;
    const arc = bend ? (chord * bend) / 2 / Math.sin(bend / 2) : chord;
    if (bend && !canBend(width, arc, bend)) break;
    const h = bend ? bulge : 0;
    const x = cx - (dz / chord) * h, z = cz + (dx / chord) * h;
    const ya = heightAt(a), yb = heightAt(b), y = touches ? (ya + yb) / 2 : heightAt([x, m.p[1], z]);
    last = [x, y, z];
    const pitch = Math.atan2(yb - ya, chord), roll = touches ? m.bank : 0;
    const stretched: Vec3 = [scale[0], scale[1], arc / own], mm = (v: number) => Math.round(v * 1000) / 1000;
    const fit: Fit = {
      position: [mm(x), mm(y), mm(z)], heading: Math.atan2(dx, dz), pitch, roll, bend,
      scale: kind.stretch ? stretched : o.scale,
    };
    out.push(roadAt ? laidOn(fit, width, arc, roadAt) : fit);
  }
  return out;
}
