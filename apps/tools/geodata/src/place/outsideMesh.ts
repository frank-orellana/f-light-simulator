// A landmark's .glb from outside (docs/SOURCES.md, the Tiltshift library) as a building of a city's tiles, its mesh as it
// came: turned to our axes, its colours toned to our light, the faces that nobody sees left out, and cut into what the
// game's format takes: parts of one colour of wall and one of roof, each solid by itself. What works for every model is
// here and nothing for one: a model that needs more is made in the model editor instead.
import { MeshoptSimplifier } from 'meshoptimizer';
import type { CityPart } from './cityTiles.ts';
import { farShape } from './farShape.ts';
import { Sight, spotsOf } from './sight.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';

type Point = Solid['points'][number];
type Colour = readonly [number, number, number];
/** Its corners wound as a city's are, the way out against their cross product. x east, y up, z north, m. */
export interface OutsideFace { p: [Point, Point, Point]; colour: Colour }

export interface Placing {
  /** Where the model's own middle is. */
  at: GeoPoint;
  /** How high the model's own ground, its y 0, is over the sea, m. */
  sea: number;
  /** Our ground over the sea, m, so far east and north of there. */
  ground: (east: number, north: number) => number;
  /** Radians clockwise from the way it came. */
  turn?: number;
  /** The same each time: the first of its parts' numbers. */
  lot: number;
}

/** What of a model is ground, which our photo shows better: level, all together this large, m², and in the middle no higher than this over ours, or over its own where that is flat on a slope of ours, m. */
const GROUND = { level: 0.9, area: 40, high: 2, own: 1 };
/** What lies on a face and is narrower than this is left out, m: seams between a roof's tiles, ribs, a window's bars. From 140 m, one pixel. Near: how near its middle has to be to the face. */
const LINE = { wide: 0.15, near: 0.3 };
/** Tops are looked under in pieces no longer than this, m; and in ones down to `least` where there is air under a part of one only, or it starts not `like` as high, m. Undersides are in steps of `step`, for pieces beside each other to become one. */
const PIECE = { most: 8, least: 4, like: 1.5, step: 0.25 };
/** A level ceiling under a pitched roof is no higher than this over where its air is found, m: behind a beam that is lower, no way of sight goes up to it. */
const LID = 4;
/** How closely it is found where air starts, m. */
const FOUND = 0.15;
/** The library's colours are stronger and darker than our light and photos show them: so much of their colour stays, and they are lightened by this power. */
const TONE = { colour: 0.65, light: 0.85 };
/** What starts no higher than this over its own ground stands on it, m. */
const STANDS = 0.1;
/** Corners this near are one, m. */
const WELD = 0.005;
/** A sheet's other side is so far behind it, m: the format keeps no two faces in one place. */
const THICK = 0.04;
/** Faces nearer to upright than this are walls to what is solid (core citySolids.ts), and to how they are painted (solid.ts). */
const LEVEL = 0.05, ROOF = 0.35;
/** Colours no further apart than this, of 255, are one: a map's shading, baked in. */
const SAME = 14;
/** Steps that lie under our ground by no more than this are lifted out of it, m: the ground's data take stairs for a slope. */
const SUNK = 2;
/** Steps that our ground brings nearer to each other's height than this become one, m: so low a riser is drawn as dashes. */
const RISE = 0.1;
/** What starts this near to its own ground stood on it, m. */
const STOOD = 0.2;
/** Pieces no longer than this are small parts, which show from near only, m: windows' frames, brackets, a baluster. From 400 m on a phone, 8 pixels; columns are longer. */
const SLIGHT = 4;
/** How far the faces of a longer piece may be from the model's own: this much of its length, so a dome stays round, and no more than so many m, half a pixel from 400 m on a phone. Small pieces, seen from near only, stay as they came. */
const FINER = 0.01, FINE = 0.2;
/** Its walls go on down by this into a slope, m. */
const FOOT = 6;

interface Gltf {
  nodes?: { mesh?: number; children?: number[]; matrix?: unknown; translation?: unknown; rotation?: unknown; scale?: unknown; extras?: { location?: [lon: number, lat: number] } }[];
  meshes?: { primitives: { attributes: { POSITION: number; COLOR_0?: number }; indices?: number; mode?: number }[] }[];
  accessors?: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }[];
  bufferViews?: { byteOffset?: number; byteStride?: number }[];
}
const SIZES: Record<string, number> = { SCALAR: 1, VEC3: 3, VEC4: 4 };

/** The triangles of a library's file, and the place it names. Throws on anything that such a file never has. */
export function readOutside(glb: Uint8Array): { faces: OutsideFace[]; location?: { lat: number; lon: number } } {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb file');
  const length = view.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as Gltf, start = 28 + length;
  const numbers = (index: number): number[] => {
    const a = json.accessors![index], v = json.bufferViews![a.bufferView], size = SIZES[a.type], from = start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (!size || v.byteStride) throw new Error(`accessor ${index} cannot be read`);
    const read = { 5126: (i: number) => view.getFloat32(from + 4 * i, true), 5125: (i: number) => view.getUint32(from + 4 * i, true), 5123: (i: number) => view.getUint16(from + 2 * i, true) }[a.componentType];
    if (!read) throw new Error(`accessor ${index} cannot be read`);
    return Array.from({ length: a.count * size }, (_, i) => read(i));
  };
  const faces: OutsideFace[] = [];
  for (const node of json.nodes ?? []) {
    if (node.matrix || node.translation || node.rotation || node.scale || node.children) throw new Error('its pieces are moved or turned');
    for (const { attributes, indices, mode = 4 } of json.meshes?.[node.mesh ?? -1]?.primitives ?? []) {
      if (mode !== 4 || indices === undefined || attributes.COLOR_0 === undefined) throw new Error('no plain coloured triangles');
      const p = numbers(attributes.POSITION), c = numbers(attributes.COLOR_0), at = numbers(indices);
      // Its z runs south: mirrored to ours, the same order of corners has the way out where a city's has it.
      const corner = (i: number): Point => [p[3 * i], p[3 * i + 1], -p[3 * i + 2]];
      for (let t = 0; t < at.length; t += 3) faces.push({ p: [corner(at[t]), corner(at[t + 1]), corner(at[t + 2])], colour: [0, 1, 2].map((k) => shown(c[4 * at[t] + k] / 65535)) as unknown as Colour });
    }
  }
  const location = json.nodes?.find((n) => n.extras?.location)?.extras?.location;
  return { faces, ...(location && { location: { lat: location[1], lon: location[0] } }) };
}
/** A linear colour as screens and our tiles have it, 0..255. */
const shown = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** The model as parts of a city, and how high over their foot its own ground is, m. far: its simpler file, for far away. MeshoptSimplifier has to be ready. */
export function outsideParts(near: readonly OutsideFace[], far: readonly OutsideFace[], { at, sea, ground, turn = 0, lot }: Placing): { parts: CityPart[]; down: number } {
  const sin = Math.sin(turn), cos = Math.cos(turn);
  const turned = (faces: readonly OutsideFace[]) => faces.map((f): OutsideFace => ({ ...f, p: f.p.map(([x, y, z]) => [x * cos + z * sin, y, z * cos - x * sin]) as unknown as OutsideFace['p'] }));
  const over = (p: Point) => p[1] + sea - ground(p[0], p[2]);
  const all = turned(near), bare = withoutGround(all, over), stays = new Set(bare), lawns = all.filter((f) => !stays.has(f));
  const own = overGround(withoutLines(bare), over), sight = new Sight(own.map((f) => f.p)), lids = byCell(own.filter((f) => isLevel(f.p)), LID), shown = onGround(seen(own, sight), lawns, over);
  // The game counts heights from its ground at one spot, and takes what is under that for foundation: the lowest there is.
  let foot: Point = [0, Infinity, 0];
  for (const { p } of shown) for (const [x, , z] of p) { const y = ground(x, z); if (y < foot[1]) foot = [x, y, z]; }
  const down = sea - foot[1], placed = ({ points, triangles }: Solid): Solid => ({ points: points.map(([x, y, z]) => [x - foot[0], y + down, z - foot[2]]), triangles });
  const centre = { ...at, lat: at.lat + foot[2] / 110990, lon: at.lon + foot[0] / (111320 * Math.cos(at.lat * Math.PI / 180)) };
  const few = rooted(withoutGround(turned(far), over), down), paint = palette([...shown, ...few]);

  const parts = new Map<string, { look: Look; blocks: Block[]; far: OutsideFace[] }>();
  const part = (look: Look) => {
    const key = `${look.wall.join()};${look.roof.join()}`;
    let one = parts.get(key);
    if (!one) parts.set(key, one = { look, blocks: [], far: [] });
    return one;
  };
  for (const { look, faces } of blocksOf(rooted(shown, down), paint)) part(look).blocks.push(blockOf(lidded(fewer(faces), sight)));
  for (const { look, faces } of farBlocks(few, paint)) part(look).far.push(...faces);
  let n = 0;
  return { down, parts: [...parts.values()].flatMap(({ look: { wall, roof }, blocks, far }) => {
    const solids = blocks.length ? layered(blocks).map((faces) => solidOf([...faces, ...ceilings(faces, sight, lids)])) : [NONE];
    return solids.map((solid, i): CityPart => ({
      solid: placed(solid), far: i ? NONE : placed(solidOf(far)), centre, lot: lot + n++, whole: true, slight: SLIGHT, foot: FOOT, look: () => ({ facade: 'plain', wall, roof }),
    }));
  }) };
}

/** Leaves out its own ground, a lawn or a paved court: what lies level beside each other in one colour. Stairs, walls and what stands on it stay. */
function withoutGround(faces: readonly OutsideFace[], over: (p: Point) => number): OutsideFace[] {
  const flat = faces.filter((f) => way(f.p)[1] > GROUND.level), patches = groups(flat, joined(flat, (f) => f.colour.join())), whole = joined(faces);
  const tops = new Map<number, number>(), out = new Set<OutsideFace>(), sunk = new Map<number, number>(), of = new Map(faces.map((f, i) => [f, whole[i]]));
  faces.forEach(({ p }, i) => tops.set(whole[i], Math.max(tops.get(whole[i]) ?? -Infinity, p[0][1], p[1][1], p[2][1])));
  for (const patch of patches.values()) {
    if (patch.reduce((sum, f) => sum + areaOf(f.p), 0) < GROUND.area) continue;
    const middle = (h: (p: Point) => number) => {
      const by = patch.map((f) => ({ h: (h(f.p[0]) + h(f.p[1]) + h(f.p[2])) / 3, area: areaOf(f.p) })).sort((a, b) => a.h - b.h), half = by.reduce((sum, b) => sum + b.area, 0) / 2;
      let sum = 0;
      return by.find((b) => (sum += b.area) >= half)!.h;
    };
    if (middle((p) => p[1]) > GROUND.own && middle(over) > GROUND.high) continue;
    for (const f of patch) out.add(f);
    // A slab goes with its sides.
    const id = of.get(patch[0])!, top = patch.reduce((m, f) => Math.max(m, f.p[0][1], f.p[1][1], f.p[2][1]), -Infinity);
    if (tops.get(id)! < top + STANDS) sunk.set(id, top);
  }
  return faces.filter((f, i) => !out.has(f) && !sunk.has(whole[i]));
}

/** Leaves out the lines on its faces: near by they cost as much as the walls, and from farther they flicker. Poles and railings, free in the air, stay. */
function withoutLines(faces: readonly OutsideFace[]): OutsideFace[] {
  const out = new Set<OutsideFace>(), thin: OutsideFace[][] = [], large: OutsideFace[] = [];
  for (const piece of groups(faces, joined(faces)).values()) if (isThin(piece)) thin.push(piece); else large.push(...piece);
  const near = byCell(large, LINE.near), middle = ([a, b, c]: OutsideFace['p']) => [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3) as unknown as Point;
  for (const piece of thin) if (piece.filter(({ p }) => { const m = middle(p); return near(m).some((f) => isOn(f.p, m, LINE.near) || isAtEdge(f.p, m, LINE.near)); }).length > piece.length / 2) for (const f of piece) out.add(f);
  return faces.filter((f) => !out.has(f));
}
/** Whether a piece is a line: straight, by how far it is from its axis; or bent, as over a roof's ridge, by its skin for its length, which is its width and height twice, or once if it is open. */
function isThin(piece: readonly OutsideFace[]): boolean {
  const points = piece.flatMap((f) => f.p), far = (from: Point) => points.reduce((m, q) => (distance(q, from) > distance(m, from) ? q : m), from), a = far(points[0]), b = far(a), long = distance(a, b) || 1;
  const across = (q: Point) => { const t = [0, 1, 2].reduce((sum, k) => sum + (q[k] - a[k]) * (b[k] - a[k]), 0) / long ** 2; return distance(q, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]); };
  if (points.every((q) => across(q) < LINE.wide)) return true;
  const sides = new Map<string, number>(), key = (q: Point) => q.map((v) => Math.round(v / WELD)).join();
  for (const { p } of piece) p.forEach((q, i) => { const o = p[(i + 1) % 3], side = [key(q), key(o)].sort().join(';'); sides.set(side, sides.has(side) ? 0 : distance(q, o)); });
  // Open along its length, a strip; a tube is open at its ends only.
  const skin = piece.reduce((sum, f) => sum + areaOf(f.p), 0) / long, open = [...sides.values()].reduce((sum, v) => sum + v, 0) > long;
  return skin < (open ? 1 : 4) * LINE.wide;
}
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Whether a place is over a face, no farther from it than this. */
function isOn(p: OutsideFace['p'], q: Point, far: number): boolean {
  const n = way(p), off = [0, 1, 2].reduce((sum, k) => sum + (q[k] - p[0][k]) * n[k], 0);
  return Math.abs(off) <= far && p.every((a, i) => { const b = p[(i + 1) % 3], c = way([a, b, q]); return c[0] * n[0] + c[1] * n[1] + c[2] * n[2] > -1e-6 || distance(a, b) < WELD; });
}
/** Whether a place is this near to a face's edge: over the bend between two walls it is over neither. */
function isAtEdge(p: OutsideFace['p'], q: Point, far: number): boolean {
  return p.some((a, i) => {
    const b = p[(i + 1) % 3], along = [0, 1, 2].map((k) => b[k] - a[k]), t = [0, 1, 2].reduce((sum, k) => sum + (q[k] - a[k]) * along[k], 0) / (distance(a, b) ** 2 || 1);
    return distance(q, a.map((v, k) => v + Math.max(0, Math.min(1, t)) * along[k]) as unknown as Point) <= far;
  });
}
/** The faces whose box comes this near to a place. */
function byCell(faces: readonly OutsideFace[], far: number): (q: Point) => OutsideFace[] {
  const SIZE = 4, cells = new Map<string, OutsideFace[]>();
  for (const f of faces) {
    const [xs, ys, zs] = [0, 1, 2].map((k) => { const v = f.p.map((q) => q[k]); return [Math.floor((Math.min(...v) - far) / SIZE), Math.floor((Math.max(...v) + far) / SIZE)]; });
    for (let x = xs[0]; x <= xs[1]; x++) for (let y = ys[0]; y <= ys[1]; y++) for (let z = zs[0]; z <= zs[1]; z++) { const key = `${x},${y},${z}`, c = cells.get(key); if (c) c.push(f); else cells.set(key, [f]); }
  }
  return (q) => cells.get(q.map((v) => Math.floor(v / SIZE)).join()) ?? [];
}

/** Lifts what one walks on out of our ground, and the walls under it with it: a step as one, as the ground may bulge into its middle, with those that then are about as high; what is larger corner by corner. */
function overGround(faces: readonly OutsideFace[], over: (p: Point) => number): OutsideFace[] {
  const key = (q: Point) => q.map((v) => Math.round(v / WELD)).join(), up = new Map<string, number>(), flat = faces.filter((f) => way(f.p)[1] > GROUND.level);
  const need = (spots: readonly Point[]) => Math.max(0, ...spots.map((q) => THICK - over(q)));
  const lift = (at: readonly Point[], by: number) => { if (by > 0 && by < SUNK) for (const q of at) if (q[1] > STANDS) up.set(key(q), Math.max(by, up.get(key(q)) ?? 0)); };
  // From the lowest: each with how high it has to be, and what lies in one tread with it.
  const steps: { at: Point[]; top: number; box: number[]; tread: { low: number; high: number } }[] = [];
  const small = [...groups(flat, joined(flat)).values()].filter((step) => {
    if (step.reduce((sum, f) => sum + areaOf(f.p), 0) < GROUND.area) return true;
    for (const q of step.flatMap((f) => f.p)) lift([q], need([q]));
    return false;
  }).map((step) => ({ step, top: Math.max(...step.flatMap((f) => f.p.map((q) => q[1]))) })).sort((a, b) => a.top - b.top);
  for (const { step, top } of small) {
    const at = step.flatMap((f) => f.p), by = need(step.flatMap((f) => spotsOf(f.p))), xs = at.map((q) => q[0]), zs = at.map((q) => q[2]), box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const before = steps.findLast((o) => o.top < top - WELD && o.box[0] < box[1] && o.box[1] > box[0] && o.box[2] < box[3] && o.box[3] > box[2])?.tread, high = top + by;
    if (!before && (!by || by >= SUNK)) continue;
    if (before && high < before.low + RISE) { before.high = Math.max(before.high, high); steps.push({ at, top, box, tread: before }); continue; }
    const least = before ? Math.max(high, before.high + RISE) : high;
    if (least > top) steps.push({ at, top, box, tread: { low: least, high: least } });
  }
  for (const { at, top, tread } of steps) lift(at, tread.high - top);
  return up.size ? faces.map((f) => ({ ...f, p: f.p.map((q) => [q[0], q[1] + (up.get(key(q)) ?? 0), q[2]]) as unknown as OutsideFace['p'] })) : [...faces];
}

/** What stood on its own ground, now left out, where that lay higher than ours, a statue on a lawn: its foot goes on down into ours. */
function onGround(faces: readonly OutsideFace[], lawns: readonly OutsideFace[], over: (p: Point) => number): OutsideFace[] {
  const near = byCell(lawns, STOOD), out: OutsideFace[] = [];
  for (const piece of groups(faces, joined(faces)).values()) {
    const low = piece.reduce((m, { p }) => Math.min(m, p[0][1], p[1][1], p[2][1]), Infinity), isFoot = (q: Point) => q[1] < low + THICK, feet = piece.flatMap((f) => f.p).filter(isFoot);
    const stood = low > STANDS && feet.some((q) => over(q) > 0 && near(q).some((f) => isOn(f.p, q, STOOD)));
    out.push(...(stood ? piece.map((f) => ({ ...f, p: f.p.map((q) => (isFoot(q) && over(q) > -1 ? [q[0], q[1] - over(q) - 1, q[2]] : q)) as unknown as OutsideFace['p'] })) : piece));
  }
  return out;
}

/** What a model's colours by themselves are for far away. */
function farBlocks(faces: readonly OutsideFace[], paint: (c: Colour) => Colour): { look: Look; faces: OutsideFace[] }[] {
  const looks = new Map<string, { look: Look; faces: OutsideFace[] }>();
  for (const { look, faces: some } of blocksOf(faces, paint)) {
    const key = `${look.wall.join()};${look.roof.join()}`, one = looks.get(key);
    if (one) one.faces.push(...some); else looks.set(key, { look, faces: [...some] });
  }
  return farShape([...looks.values()].map(({ look, faces: some }) => ({ look, faces: some.map((f) => f.p) }))).map(({ look, faces: some }) => ({ look, faces: some.map((p) => ({ colour: look.wall, p })) }));
}

/** A piece in as few faces as its shape needs. Its open edges stay where they are: another piece, a wall under a roof, goes on from there. */
function fewer(faces: OutsideFace[]): OutsideFace[] {
  const { low, high } = blockOf(faces), long = Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2]);
  if (long <= SLIGHT) return faces;
  return simpler(faces, Math.min(FINE, FINER * long), ['LockBorder']);
}
/** In fewer faces, none farther than `off` from where they were, m. */
function simpler(faces: readonly OutsideFace[], off: number, how: 'LockBorder'[]): OutsideFace[] {
  const { points, triangles } = solidOf(faces), [few] = MeshoptSimplifier.simplify(new Uint32Array(triangles.flat()), new Float32Array(points.flat()), 3, 0, off, [...how, 'ErrorAbsolute']);
  return Array.from({ length: few.length / 3 }, (_, t): OutsideFace => ({ colour: faces[0].colour, p: [points[few[3 * t]], points[few[3 * t + 1]], points[few[3 * t + 2]]] }));
}

/** The undersides that a part lacks: the game takes all that is under a top for solid, down to the next underside of the same part, so where air lies there the top gets one above that air: as it slopes itself, or level over a level ceiling (lids: those of the whole model), which it would come through. */
function ceilings(faces: readonly OutsideFace[], sight: Sight, lids: (q: Point) => OutsideFace[]): OutsideFace[] {
  const levels = faces.filter((f) => Math.abs(way(f.p)[1]) > LEVEL), out: OutsideFace[] = [];
  const cells = new Map<string, OutsideFace[]>(), cell = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  for (const f of levels) {
    const [xs, zs] = [0, 2].map((k) => f.p.map((q) => Math.floor(q[k] / 4)));
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) for (let z = Math.min(...zs); z <= Math.max(...zs); z++) { const key = `${x},${z}`, c = cells.get(key); if (c) c.push(f); else cells.set(key, [f]); }
  }
  // Asked piece by piece, as a roof's edge over a wall is not to hollow the house. From: how far under the top the air starts, 0: nowhere, NaN: not the same all over, and done. Lid: how high the level ceiling over that air is.
  interface Under { from: number; lid?: number }
  const add = (p: OutsideFace['p'], f: OutsideFace, { from, lid }: Under) => {
    if (from > 0) out.push({ ...f, p: [p[0], p[2], p[1]].map((q) => [q[0], lid === undefined ? q[1] - from : Math.min(lid + PIECE.step, q[1] - THICK), q[2]]) as unknown as OutsideFace['p'] });
  };
  const at = (q: Point, f: OutsideFace): Under => {
    const from = airUnder(q, f);
    if (!from || isLevel(f.p)) return { from };
    const air: Point = [q[0], q[1] - from, q[2]], over = lids(air).filter((o) => isOn(o.p, air, LID)).map((o) => o.p[0][1]).filter((h) => h > air[1] - FOUND && h < q[1] - THICK);
    return over.length ? { from, lid: Math.min(...over) } : { from };
  };
  // Beams and coffers are one ceiling, as high as the highest of them: what is over the others is hidden.
  const shared = (unders: readonly Under[]) => { const lids = unders.map((u) => u.lid ?? NaN), high = Math.max(...lids); return high - Math.min(...lids) < PIECE.like ? high : undefined; };
  const under = (p: OutsideFace['p'], f: OutsideFace): Under => {
    const long = Math.max(...p.map((q, i) => Math.hypot(q[0] - p[(i + 1) % 3][0], q[2] - p[(i + 1) % 3][2])));
    if (long <= PIECE.most) {
      const middle = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3) as unknown as Point, here = at(middle, f), { from } = here;
      const round = p.map((q) => at([0, 1, 2].map((k) => 0.3 * middle[k] + 0.7 * q[k]) as unknown as Point, f)), over = [here, ...round].filter((u) => u.lid !== undefined), lid = over.length > 1 ? shared(over) : undefined;
      const like = (u: Under) => u.from > 0 === from > 0 && (Math.abs(u.from - from) < PIECE.like || (lid !== undefined && over.includes(u)));
      if (long <= PIECE.least || round.every(like)) return { from: from < PIECE.step ? from : Math.floor(from / PIECE.step) * PIECE.step, lid };
    }
    const [a, b, c] = p, mids = [[a, b], [b, c], [c, a]].map(([q, r]): Point => [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2, (q[2] + r[2]) / 2]);
    const four = [[a, mids[0], mids[2]], [mids[0], b, mids[1]], [mids[2], mids[1], c], mids] as unknown as OutsideFace['p'][], unders = four.map((t) => under(t, f)), from = unders.map((u) => u.from), least = Math.min(...from);
    const lid = shared(unders);
    if ((lid !== undefined || Math.max(...from) - least < 1) && (least > 0 || Math.max(...from) === 0)) return { from: least, lid };
    four.forEach((t, i) => add(t, f, unders[i]));
    return { from: NaN };
  };
  /** How far under a place on a top the air starts; 0: nowhere. */
  const airUnder = ([x, y, z]: Point, f: OutsideFace): number => {
    let next = 0;
    for (const o of cells.get(cell(x, z)) ?? []) { const h = o === f ? undefined : heightOn(o.p, x, z); if (h !== undefined && h < y - 0.02 && h > next) next = h; }
    const airy = (d: number) => sight.airy([x + 1e-3, y - d, z + 1e-3]);
    // Down to what is next, in steps that no storey of air fits between; not to the ground, where a house open below looks like air.
    const last = y - Math.max(next, 0.8) - 0.2;
    let above = 0, d = Math.min(0.3, last);
    if (last <= 0) return 0;
    while (!airy(d)) { if (d >= last) return 0; above = d; d = Math.min(last, d + Math.min(d, 1.5)); }
    while (d - above > FOUND) { const half = (above + d) / 2; if (airy(half)) d = half; else above = half; }
    return Math.max(THICK, above);
  };
  for (const f of levels) if (way(f.p)[1] > 0) add(f.p, f, under(f.p, f));
  return out.length ? simpler(out, 0.02, []) : out;
}
/** A tower's shaft that ends open under what stands on it gets a top there, which nobody sees, to be solid: only one without a yard, whose walls are all on its outline. */
function lidded(faces: OutsideFace[], sight: Sight): OutsideFace[] {
  const { low, high } = blockOf(faces);
  if (high[1] - low[1] < 2) return faces;
  const spots = [...new Map(faces.flatMap((f) => f.p).map((q) => [`${q[0].toFixed(2)},${q[2].toFixed(2)}`, q])).values()].sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const turn = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
  const half = (from: Point[]) => { const out: Point[] = []; for (const q of from) { while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); } return out.slice(0, -1); };
  const hull = [...half(spots), ...half([...spots].reverse())];
  if (hull.length < 3 || spots.some((q) => hull.every((a, i) => { const b = hull[(i + 1) % hull.length]; return turn(a, b, q) / Math.hypot(b[0] - a[0], b[2] - a[2]) > 0.5; }))) return faces;
  const top = hull.map(([x, , z]): Point => [x, high[1], z]), mid = [0, 1, 2].map((k) => top.reduce((sum, q) => sum + q[k], 0) / top.length);
  if (faces.some((f) => way(f.p)[1] > LEVEL && heightOn(f.p, mid[0], mid[2])! > high[1] - 1) || [mid, ...top].some((q) => sight.airy([0.1 * mid[0] + 0.9 * q[0], high[1] + 0.1, 0.1 * mid[2] + 0.9 * q[2]], true))) return faces;
  return [...faces, ...top.slice(2).map((q, i): OutsideFace => { const p: OutsideFace['p'] = [top[0], top[i + 1], q]; return { ...faces[0], p: way(p)[1] > 0 ? p : [p[0], p[2], p[1]] }; })];
}
function heightOn([a, b, c]: readonly Point[], x: number, z: number): number | undefined {
  const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]), u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
  return u >= 0 && v >= 0 && u + v <= 1 ? u * a[1] + v * b[1] + (1 - u - v) * c[1] : undefined;
}

const NONE: Solid = { points: [], triangles: [] };
const way = ([a, b, c]: readonly Point[]): Point => {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]], size = Math.hypot(...n) || 1;
  return [n[0] / size, n[1] / size, n[2] / size];
};
const isLevel = (p: readonly Point[]) => Math.abs(way(p)[1]) > 0.9999;
const areaOf = ([a, b, c]: readonly Point[]) => Math.hypot((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;

/**
 * What of it shows, the way it is seen from: the library draws both sides of every face, the game only the outer. A
 * sheet that shows from both, as a flag, gets its other side; what shows from neither is left out, but level faces
 * of what else shows, by which the game tells what is solid.
 */
function seen(faces: readonly OutsideFace[], sight: Sight): OutsideFace[] {
  const out: OutsideFace[] = [], shows = faces.map((f) => sight.sides(f.p, way(f.p)));
  const whole = joined(faces), some = new Set(whole.filter((_, i) => shows[i].front || shows[i].back));
  faces.forEach((f, i) => {
    const { front, back } = shows[i], n = way(f.p), turned: OutsideFace = { ...f, p: [f.p[0], f.p[2], f.p[1]] };
    if (!front && back) out.push(turned);
    else if (front || (Math.abs(n[1]) > LEVEL && some.has(whole[i]))) out.push(f);
    if (front && back) out.push({ ...turned, p: turned.p.map((q) => q.map((v, k) => v - THICK * n[k])) as unknown as OutsideFace['p'] });
  });
  return out;
}

/** What stands on its own ground goes on into ours, which may lie lower there: the game takes what is under the foot down as foundation. */
function rooted(faces: readonly OutsideFace[], down: number): OutsideFace[] {
  const whole = joined(faces), ends = new Map<number, [low: number, high: number]>();
  faces.forEach(({ p }, i) => { const e = ends.get(whole[i]) ?? [Infinity, -Infinity], ys = p.map((q) => q[1]); ends.set(whole[i], [Math.min(e[0], ...ys), Math.max(e[1], ...ys)]); });
  return faces.map((f, i) => {
    const [low, high] = ends.get(whole[i])!;
    return low > STANDS || high - low < STANDS ? f : { ...f, p: f.p.map(([x, y, z]) => [x, y < low + THICK ? Math.min(y, -down - 1) : y, z]) as unknown as OutsideFace['p'] };
  });
}

/** For each face, a number that those joined to it by their corners have too, if they are alike. */
function joined(faces: readonly OutsideFace[], alike: (f: OutsideFace) => string = () => ''): number[] {
  const ids = new Map<string, number>(), up: number[] = [];
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const own = faces.map((f) => {
    const [a, b, c] = f.p.map((q) => {
      const key = `${q.map((v) => Math.round(v / WELD)).join()};${alike(f)}`;
      let id = ids.get(key);
      if (id === undefined) { ids.set(key, id = up.length); up.push(id); }
      return root(id);
    });
    up[b] = a;
    up[root(c)] = a;
    return a;
  });
  return own.map(root);
}

function groups(faces: readonly OutsideFace[], ids: readonly number[]): Map<number, OutsideFace[]> {
  const out = new Map<number, OutsideFace[]>();
  faces.forEach((f, i) => { const g = out.get(ids[i]); if (g) g.push(f); else out.set(ids[i], [f]); });
  return out;
}

interface Look { wall: Colour; roof: Colour }
/** Its blocks, the faces that hold together, each with the colours that most of its walls and roofs have. Its other walls are blocks of their own. */
function blocksOf(faces: readonly OutsideFace[], paint: (c: Colour) => Colour): { look: Look; faces: OutsideFace[] }[] {
  const blocks = groups(faces, joined(faces)), out: { look: Look; faces: OutsideFace[] }[] = [];
  for (const all of blocks.values()) {
    const most = (some: readonly OutsideFace[]) => {
      const sums = new Map<string, { c: Colour; area: number }>();
      for (const f of some) { const c = paint(f.colour), s = sums.get(c.join()); if (s) s.area += areaOf(f.p); else sums.set(c.join(), { c, area: areaOf(f.p) }); }
      return [...sums.values()].sort((a, b) => b.area - a.area)[0]?.c;
    };
    const isRoof = (f: OutsideFace) => way(f.p)[1] > ROOF, wall = most(all.filter((f) => !isRoof(f))), roof = most(all.filter(isRoof));
    const look = { wall: wall ?? roof!, roof: roof ?? wall! }, others = new Map<string, OutsideFace[]>();
    const own = all.filter((f) => {
      const c = paint(f.colour), key = c.join();
      if (Math.abs(way(f.p)[1]) > LEVEL || key === look.wall.join()) return true;
      const o = others.get(key);
      if (o) o.push(f); else others.set(key, [f]);
      return false;
    });
    out.push({ look, faces: own }, ...[...others.values()].map((o) => { const c = paint(o[0].colour); return { look: { wall: c, roof: c }, faces: o }; }));
  }
  return out;
}

/** Its colours toned, those that hardly differ as one, the most used first. */
function palette(faces: readonly OutsideFace[]): (c: Colour) => Colour {
  const areas = new Map<string, { c: Colour; area: number }>();
  for (const f of faces) { const key = f.colour.join(), a = areas.get(key); if (a) a.area += areaOf(f.p); else areas.set(key, { c: f.colour, area: areaOf(f.p) }); }
  const kept: Colour[] = [], as = new Map<string, Colour>();
  for (const [key, { c }] of [...areas].sort(([, a], [, b]) => b.area - a.area)) {
    let own = kept.find((k) => Math.hypot(k[0] - c[0], k[1] - c[1], k[2] - c[2]) < SAME);
    if (!own) kept.push(own = c);
    as.set(key, toned(own));
  }
  return (c) => as.get(c.join())!;
}

function toned([r, g, b]: Colour): Colour {
  const grey = 0.3 * r + 0.59 * g + 0.11 * b;
  return [r, g, b].map((v) => Math.round(255 * ((grey + TONE.colour * (v - grey)) / 255) ** TONE.light)) as unknown as Colour;
}

interface Block { faces: OutsideFace[]; level: boolean; low: Point; high: Point }
function blockOf(faces: OutsideFace[]): Block {
  const all = faces.flatMap((f) => f.p), of = (least: (...v: number[]) => number, from: number) => [0, 1, 2].map((k) => all.reduce((m, q) => least(m, q[k]), from)) as unknown as Point;
  return { faces, level: faces.some((f) => Math.abs(way(f.p)[1]) > LEVEL), low: of(Math.min, Infinity), high: of(Math.max, -Infinity) };
}
/** Those that start inside or on another one apart from it: the game takes a point for solid where the first face of a part over it is a top. */
function layered(blocks: readonly Block[]): OutsideFace[][] {
  const TOUCH = 0.02, out: Block[][] = [];
  const meet = (a: Block, b: Block) => a.level && b.level && [0, 2].every((k) => a.low[k] < b.high[k] - TOUCH && b.low[k] < a.high[k] - TOUCH);
  for (const block of [...blocks].sort((a, b) => a.low[1] - b.low[1])) {
    const layer = out.find((l) => !l.some((o) => meet(block, o)));
    if (layer) layer.push(block); else out.push([block]);
  }
  return out.map((l) => l.flatMap((b) => b.faces));
}
function solidOf(faces: readonly OutsideFace[] | OutsideFace[]): Solid {
  const out: Solid = { points: [], triangles: [] }, ids = new Map<string, number>();
  for (const { p } of faces) out.triangles.push(p.map((q) => {
    const key = q.map((v) => Math.round(v * 1e4)).join();
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, id = out.points.length); out.points.push(q); }
    return id;
  }) as [number, number, number]);
  return out;
}
