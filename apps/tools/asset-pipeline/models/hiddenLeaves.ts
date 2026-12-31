// Leaf cards that others hide: a crown is many cards deep, and those at its heart show next to nothing from any side, yet
// the graphics card works out every pixel of theirs. treeSet.ts leaves them out of the near models, whatever the tree.
import { cross, dot, normalize, type Vec3 } from '../../../../packages/core/src/math.ts';
import { pieces, type FileMesh } from './treeMesh.ts';
import type { Cover } from './treeOutlines.ts';

/** How much of all that is seen of a tree may change, a pixel that comes to show what is behind the tree counting as GAP that show another leaf. */
const SHARE = 0.1, GAP = 30;
/** From how many sides a tree is looked at, evenly from a little below it to straight above, and how many pixels wide it is there. */
const SIDES = 96, SIZE = 256;
const LOWEST = -0.35;
const WOOD = -1;

const views = Array.from({ length: SIDES }, (_, i): Vec3 => {
  const y = LOWEST + (1 - LOWEST) * (i + 0.5) / SIDES, out = Math.sqrt(1 - y * y), turn = i * 2.399963; // the golden angle
  return [out * Math.cos(turn), y, out * Math.sin(turn)];
});

/** The meshes without the leaf cards that hardly show, least first, each time by what is left. cover: a leaf picture's, by its number. */
export function withoutHiddenLeaves<M extends FileMesh & { leaf: boolean }>(meshes: M[], cover: (picture: number) => Cover, { share = SHARE, size = SIZE } = {}): M[] {
  const cards = meshes.flatMap((mesh) => mesh.leaf ? pieces(mesh).map(({ triangles }) => ({ mesh, triangles })) : []);
  const cardOf = new Map(meshes.map((mesh) => [mesh, new Int32Array(mesh.index.length / 3).fill(WOOD)]));
  cards.forEach(({ mesh, triangles }, i) => { for (const t of triangles) cardOf.get(mesh)![t / 3] = i; });
  // What each pixel of each view shows, the nearest first, down to the first wood: the cards one after another, and where each pixel's end.
  const deep: number[] = [], ends: number[] = [];
  for (const view of views) for (const pixel of layers(meshes, cardOf, view, cover, size)) {
    if (!pixel) continue;
    for (const [, card] of pixel.sort((a, b) => b[0] - a[0])) {
      if (deep.length === (ends.at(-1) ?? 0) || deep.at(-1) !== card) deep.push(card);
      if (card === WOOD) break;
    }
    ends.push(deep.length);
  }
  const gone = new Uint8Array(cards.length), cost = new Float64Array(cards.length);
  for (let left = share * ends.length; ;) {
    cost.fill(0);
    let from = 0;
    for (const end of ends) {
      let first = from, next = 0;
      from = end;
      while (first < end && deep[first] !== WOOD && gone[deep[first]]) first++;
      if (first === end || deep[first] === WOOD) continue;
      for (next = first + 1; next < end && deep[next] !== WOOD && (gone[deep[next]] || deep[next] === deep[first]);) next++;
      cost[deep[first]] += next === end ? GAP : 1;
    }
    let least = -1;
    cost.forEach((v, i) => { if (!gone[i] && (least < 0 || v < cost[least])) least = i; });
    if (least < 0 || cost[least] > left) break;
    left -= cost[least];
    gone[least] = 1;
  }
  return meshes.map((mesh) => {
    const own = cardOf.get(mesh)!;
    return { ...mesh, index: mesh.index.filter((_, i) => { const card = own[Math.floor(i / 3)]; return card === WOOD || !gone[card]; }) };
  });
}

/** From one side, per pixel: how near and which card (or wood) each thing there is; none where there is nothing. */
function layers<M extends FileMesh & { leaf: boolean }>(meshes: M[], cardOf: Map<M, Int32Array>, view: Vec3, cover: (picture: number) => Cover, size: number) {
  const all = meshes.flatMap((m) => m.at), low = [0, 1, 2].map((k) => all.reduce((v, p) => Math.min(v, p[k]), Infinity)), high = [0, 1, 2].map((k) => all.reduce((v, p) => Math.max(v, p[k]), -Infinity));
  const middle = low.map((v, k) => (v + high[k]) / 2), scale = size / Math.hypot(...low.map((v, k) => high[k] - v));
  const right = normalize(cross([0, 1, 0], view)), up = cross(view, right), pixels = new Array<[number, number][] | undefined>(size * size);
  for (const mesh of meshes) {
    const picture = mesh.leaf ? cover(mesh.picture!) : undefined, own = cardOf.get(mesh)!;
    const at = mesh.at.map((p): Vec3 => { const q = p.map((v, k) => v - middle[k]) as unknown as Vec3; return [dot(q, right) * scale + size / 2, dot(q, up) * scale + size / 2, dot(q, view)]; });
    for (let t = 0; t < mesh.index.length; t += 3) {
      const [i, j, k] = mesh.index.slice(t, t + 3), a = at[i], b = at[j], c = at[k], area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-6) continue; // edge-on
      const end = Math.max(a[0], b[0], c[0]), top = Math.max(a[1], b[1], c[1]);
      for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y < top; y++) for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x < end; x++) {
        const px = x + 0.5 - a[0], py = y + 0.5 - a[1], v = (px * (c[1] - a[1]) - py * (c[0] - a[0])) / area, w = ((b[0] - a[0]) * py - (b[1] - a[1]) * px) / area, u = 1 - v - w;
        if (u < 0 || v < 0 || w < 0) continue;
        if (picture) {
          const [s, r] = [0, 1].map((n) => u * mesh.uv[i][n] + v * mesh.uv[j][n] + w * mesh.uv[k][n]), within = (n: number, most: number) => Math.min(most - 1, Math.max(0, Math.floor(n * most)));
          if (picture.at(within(s, picture.width), picture.height - 1 - within(r, picture.height)) < 128) continue;
        }
        (pixels[y * size + x] ??= []).push([u * a[2] + v * b[2] + w * c[2], own[t / 3]]);
      }
    }
  }
  return pixels;
}
