// Logan's control tower: two concrete shafts, a dark block of offices between them high up, the cab
// and its dome. Its shape from above is measured (the scan of scans/logan.json); its faces are after
// public-domain photos of 2009 on Wikimedia Commons.
import { box, circle, stack, type Level, type Ring } from './rings.ts';
import type { ScannedBuilding } from './scanned.ts';

/** Its middle, and how far east of north it points: its rings are along the tower and across it. */
const AT = { lat: 42.36294444 + 312.6 / 111_080, lon: -71.00638888 - 992.8 / 82_330 }, TURN = 32.3 * Math.PI / 180;

/** The rings' solid as a scan's building has it: turned, in cm. */
function solid(levels: readonly Level[]) {
  const { points, triangles } = stack(levels), sin = Math.sin(TURN), cos = Math.cos(TURN);
  return { points: points.flatMap(([v, y, u]) => [u * sin + v * cos, y, u * cos - v * sin].map((k) => Math.round(k * 100))), triangles: triangles.flat() };
}

/** One shaft, round outside, its inner side nearly flat. */
function shaft(side: 1 | -1): Ring {
  const ring: Ring = [];
  for (let i = 0; i <= 10; i++) { const a = Math.PI * (i / 10 - 0.5); ring.push([11.5 + 5.1 * Math.cos(a), 5 * Math.sin(a)]); }
  ring.push([9.4, 5], [8.5, 3.8], [8.5, -3.8], [9.4, -5]);
  return side > 0 ? ring.reverse() : ring.map(([u, v]): [number, number] => [-u, v]);
}

export function loganTower(): ScannedBuilding[] {
  const concrete = [178, 166, 146] as const, dark = [66, 56, 52] as const, white = [232, 232, 228] as const;
  const part = (facade: ScannedBuilding['facade'], wall: readonly [number, number, number], rings: readonly Level[], roof = wall): ScannedBuilding => (
    { name: 'Control tower', facade, wall: [...wall], roof: [...roof], ...AT, ...solid(rings) });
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
