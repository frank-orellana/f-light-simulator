// Logan's control tower: two concrete shafts, a dark block of offices between them high up, the cab
// and its dome. Its shape from above is measured (the scan of scans/logan.json); its faces are after
// public-domain photos of 2009 on Wikimedia Commons.
import type { ScannedBuilding } from './scanned.ts';

/** Along the tower and across it, m, clockwise so: anticlockwise on the map, from above. */
type Ring = [number, number][];
/** Its middle, and how far east of north it points. */
const AT = { lat: 42.36294444 + 312.6 / 111_080, lon: -71.00638888 - 992.8 / 82_330 }, TURN = 32.3 * Math.PI / 180;

/** A solid of rings one above the other, each with as many corners, closed at both ends. */
function stack(rings: { y: number; ring: Ring }[]) {
  const n = rings[0].ring.length, sin = Math.sin(TURN), cos = Math.cos(TURN);
  const points = rings.flatMap(({ y, ring }) => ring.flatMap(([u, v]) => [u * sin + v * cos, y, u * cos - v * sin].map((k) => Math.round(k * 100))));
  const triangles: number[] = [];
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + (i + 1) % n;
    triangles.push(a, b, b + n, a, b + n, a + n);
  }
  const top = (rings.length - 1) * n;
  for (let i = 1; i + 1 < n; i++) triangles.push(top, top + i, top + i + 1, 0, i + 1, i);
  return { points, triangles };
}
const circle = (r: number, n: number, u = 0): Ring => Array.from({ length: n }, (_, i) => [u + r * Math.sin(i / n * 2 * Math.PI), r * Math.cos(i / n * 2 * Math.PI)]);
const box = (u: number, v: number): Ring => [[-u, -v], [-u, v], [u, v], [u, -v]];

/** One shaft, round outside, its inner side nearly flat. */
function shaft(side: 1 | -1): Ring {
  const ring: Ring = [];
  for (let i = 0; i <= 10; i++) { const a = Math.PI * (i / 10 - 0.5); ring.push([11.5 + 5.1 * Math.cos(a), 5 * Math.sin(a)]); }
  ring.push([9.4, 5], [8.5, 3.8], [8.5, -3.8], [9.4, -5]);
  return side > 0 ? ring.reverse() : ring.map(([u, v]): [number, number] => [-u, v]);
}

export function loganTower(): ScannedBuilding[] {
  const concrete = [178, 166, 146] as const, dark = [66, 56, 52] as const, white = [232, 232, 228] as const;
  const part = (facade: ScannedBuilding['facade'], wall: readonly [number, number, number], rings: Parameters<typeof stack>[0], roof = wall): ScannedBuilding => (
    { name: 'Control tower', facade, wall: [...wall], roof: [...roof], ...AT, ...stack(rings) });
  const gable = (u: number, y: number) => ({ y, ring: box(u, 4.9) });
  return [
    part('plain', concrete, [{ y: -1.2, ring: shaft(1) }, { y: 71.4, ring: shaft(1) }]),
    part('plain', concrete, [{ y: -1.2, ring: shaft(-1) }, { y: 71.4, ring: shaft(-1) }]),
    part('plain', dark, [{ y: 45.6, ring: box(8.6, 3.4) }, { y: 48.6, ring: box(8.6, 4.4) }]),
    part('strips', dark, [{ y: 48.6, ring: box(8.6, 4.4) }, { y: 64.6, ring: box(8.6, 4.4) }]),
    part('plain', dark, [{ y: 64.6, ring: box(8.6, 4.7) }, { y: 71.4, ring: box(8.6, 4.7) }]),
    part('plain', dark, [gable(10.6, 71.4), gable(5.2, 74.5)], white),
    part('plain', dark, [{ y: 74.4, ring: circle(3.2, 12) }, { y: 76.2, ring: circle(3.4, 12) }, { y: 77.6, ring: circle(4.4, 12) }]),
    part('glass', [58, 60, 62], [{ y: 77.6, ring: circle(4.4, 12) }, { y: 80.2, ring: circle(4.1, 12) }]),
    part('plain', dark, [{ y: 80.2, ring: circle(4.2, 12) }, { y: 80.8, ring: circle(3.8, 12) }]),
    part('plain', white, [{ y: 80.8, ring: circle(2.7, 12) }, { y: 82.2, ring: circle(2.7, 12) }, { y: 83, ring: circle(2, 12) }, { y: 83.5, ring: circle(0.8, 12) }]),
  ];
}
