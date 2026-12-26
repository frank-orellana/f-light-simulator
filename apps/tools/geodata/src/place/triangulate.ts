import earcut from 'earcut';

/** Triangles for an outline and the holes in it. */
export function triangulate(rings: [number, number][][]) {
  const all = rings.flat(), holes = rings.slice(0, -1).map((_, i) => rings.slice(0, i + 1).reduce((n, r) => n + r.length, 0)), t = earcut(all.flat(), holes);
  return Array.from({ length: t.length / 3 }, (_, i) => [all[t[3 * i]], all[t[3 * i + 1]], all[t[3 * i + 2]]] as [[number, number], [number, number], [number, number]]);
}
