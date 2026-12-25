// Parts of a city's model that are inside out: their top faces down and their underside up. The game draws
// a face from its front only and takes one that faces up for a roof (core citySolids.ts), so such a deck is
// see-through from above and solid from its underside down to the water. Boston has them in the Zakim Bridge's
// outer lanes, the BU and Harvard Bridges and a few hundred buildings.
import type { Model } from './decks.ts';

/** Faces nearer to upright than this are walls. */
const LEVEL = 0.05;
/** Heights nearer than this are one face, seen twice, m. */
const SAME = 0.02;

/** The model with those parts turned; metre: how long one is in its units. The same model if there are none. */
export function turnShells(model: Model, metre: number): Model {
  const { points, triangles } = model, ids = new Map<string, number>();
  const weld = points.map((p) => {
    const key = p.map((v) => Math.round(v / (SAME * metre))).join();
    let id = ids.get(key);
    if (id === undefined) ids.set(key, id = ids.size);
    return id;
  });
  // Triangles that meet at an edge and agree which way is out are one shell: each goes along it the other way.
  const of = triangles.map((_, i) => i), root = (i: number) => { while (of[i] !== i) i = of[i] = of[of[i]]; return i; };
  const sides = new Map<string, number>();
  triangles.forEach((t, i) => { for (let k = 0; k < 3; k++) sides.set(`${weld[t[k]]},${weld[t[(k + 1) % 3]]}`, i); });
  triangles.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      const other = sides.get(`${weld[t[(k + 1) % 3]]},${weld[t[k]]}`);
      if (other !== undefined) of[root(i)] = root(other);
    }
  });
  const shells = new Map<number, number[]>();
  triangles.forEach((_, i) => { const shell = shells.get(root(i)); if (shell) shell.push(i); else shells.set(root(i), [i]); });

  const turned = new Set<number>();
  for (const shell of shells.values()) {
    const level = shell.map((i) => {
      const [a, b, c] = triangles[i].map((k) => points[k]);
      const up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); // twice its area seen from above
      const size = Math.hypot((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), up);
      return { a, b, c, up, level: Math.abs(up) > LEVEL * size };
    }).filter((f) => f.level);
    if (!level.some((f) => f.up > 0) || !level.some((f) => f.up < 0)) continue; // a roof or a floor alone tells nothing
    // Looked at from above through the middle of each: the highest should face up.
    // Both where there is something below it, and in all: floors and walls without a roof are the right way round.
    let right = 0, all = 0;
    for (const f of level) {
      const x = (f.a[0] + f.b[0] + f.c[0]) / 3, y = (f.a[1] + f.b[1] + f.c[1]) / 3, own = (f.a[2] + f.b[2] + f.c[2]) / 3;
      let below = false, covered = false;
      for (const g of level) {
        if (g === f) continue;
        const u = ((g.b[0] - x) * (g.c[1] - y) - (g.b[1] - y) * (g.c[0] - x)) / g.up, v = ((g.c[0] - x) * (g.a[1] - y) - (g.c[1] - y) * (g.a[0] - x)) / g.up;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const height = u * g.a[2] + v * g.b[2] + (1 - u - v) * g.c[2] - own;
        if (height > SAME * metre) { covered = true; break; }
        if (height < -SAME * metre) below = true;
      }
      if (covered) continue;
      all += f.up;
      if (below) right += f.up;
    }
    if (right < 0 && all < 0) for (const i of shell) turned.add(i);
  }
  return turned.size ? { points, triangles: triangles.map(([a, b, c], i) => (turned.has(i) ? [a, c, b] : [a, b, c])) } : model;
}
