// Shared by the map editor and the builder. Points are metres east and north of the place origin.
import { inRing } from '../../../../../packages/core/src/math.ts';

const kinds = ['water', 'dry', 'treesHere', 'noTrees', 'noBuildings', 'hideOne'] as const;
export type FixKind = typeof kinds[number];
export type Point = [number, number];
export interface SceneryFix { kind: FixKind; points: Point[] }

export function validFix(f: SceneryFix): boolean {
  if (!f || !kinds.includes(f.kind) || !Array.isArray(f.points) || f.points.length > 256
    || !f.points.every(p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(v) && Math.abs(v) <= 100_000))) return false;
  if (f.kind === 'hideOne') return f.points.length === 1;
  if (f.points.length < 3) return false;
  let area = 0;
  for (let i = 0; i < f.points.length; i++) {
    const [x, z] = f.points[i], [a, b] = f.points[(i + 1) % f.points.length];
    area += x * b - z * a;
  }
  return Math.abs(area) > 0;
}

/** Compile once per build. Test the newest matching edit first, skipping distant outlines. */
export function fixSampler(fixes: SceneryFix[], ...kinds: FixKind[]) {
  const edits = fixes.filter(f => kinds.includes(f.kind)).reverse().map(({ kind, points }) => {
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    return { kind, points, west: Math.min(...xs), east: Math.max(...xs), south: Math.min(...zs), north: Math.max(...zs) };
  });
  return (x: number, z: number): FixKind | undefined => {
    for (const { kind, points, west, east, south, north } of edits) {
      if (x < west || x > east || z < south || z > north) continue;
      if (kind === 'hideOne') return kind; // exact centre from buildings.json
      if (inRing(points, x, z)) return kind;
    }
  };
}
