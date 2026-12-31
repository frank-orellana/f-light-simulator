// A landmark's .glb from outside (docs/SOURCES.md, the Tiltshift library) as a building of a city's tiles, its mesh as it
// came: turned to our axes, its colours toned to our light, the faces that nobody sees left out, and cut into what the
// game's format takes: parts of one colour of wall and one of roof, each solid by itself. What works for every model is
// here and nothing for one: a model that needs more is made in the model editor instead.
import type { CityPart } from './cityTiles.ts';
import { Sight } from './sight.ts';
import type { GeoPoint } from './simCore.ts';
import type { Solid } from './solid.ts';

type Point = Solid['points'][number];
type Colour = readonly [number, number, number];
/** Its corners wound as a city's are, the way out against their cross product. x east, y up, z north, m. */
export interface OutsideFace { p: [Point, Point, Point]; colour: Colour }

export interface Placing {
  /** Where the model's own middle is. */
  at: GeoPoint;
  /** The spot that its heights are counted from, m east and north of there, and how far that lies under the model's own ground, m: the lowest ground there is to it, as the game takes only what is lower for foundation. */
  foot?: readonly [east: number, north: number, down: number];
  /** Radians clockwise from the way it came. */
  turn?: number;
  /** The same each time: the first of its parts' numbers. */
  lot: number;
  /** Its colours' light, 1: as they came. */
  light?: number;
}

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

/** The model as parts of a city. far: its simpler file, for far away. */
export function outsideParts(near: readonly OutsideFace[], far: readonly OutsideFace[], { at, foot: [east, north, down] = [0, 0, 0], turn = 0, lot, light = 1 }: Placing): CityPart[] {
  const sin = Math.sin(turn), cos = Math.cos(turn), paint = palette([...near, ...far], light);
  const placed = ({ points, triangles }: Solid): Solid => ({ points: points.map(([x, y, z]) => [x * cos + z * sin - east, y + down, z * cos - x * sin - north]), triangles });
  const centre = { ...at, lat: at.lat + north / 110990, lon: at.lon + east / (111320 * Math.cos(at.lat * Math.PI / 180)) };
  const parts = new Map<string, { look: Look; blocks: Block[]; far: OutsideFace[] }>();
  const part = (look: Look) => {
    const key = `${look.wall.join()};${look.roof.join()}`;
    let own = parts.get(key);
    if (!own) parts.set(key, own = { look, blocks: [], far: [] });
    return own;
  };
  for (const { look, faces } of blocksOf(rooted(seen(near), down), paint)) part(look).blocks.push(blockOf(faces));
  for (const { look, faces } of blocksOf(rooted(far, down), paint)) part(look).far.push(...faces);
  let n = 0;
  return [...parts.values()].flatMap(({ look: { wall, roof }, blocks, far }) => {
    const solids = blocks.length ? layered(blocks).map(solidOf) : [NONE];
    return solids.map((solid, i): CityPart => ({
      solid: placed(solid), far: i ? NONE : placed(solidOf(far)), centre, lot: lot + n++, whole: true, foot: FOOT, look: () => ({ facade: 'plain', wall, roof }),
    }));
  });
}

const NONE: Solid = { points: [], triangles: [] };
const way = ([a, b, c]: readonly Point[]): Point => {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]], size = Math.hypot(...n) || 1;
  return [n[0] / size, n[1] / size, n[2] / size];
};
const areaOf = ([a, b, c]: readonly Point[]) => Math.hypot((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;

/**
 * What of it shows, the way it is seen from: the library draws both sides of every face, the game only the outer. A
 * sheet that shows from both, as a flag, gets its other side; what shows from neither is left out, but level faces
 * of what else shows, by which the game tells what is solid.
 */
function seen(faces: readonly OutsideFace[]): OutsideFace[] {
  const sight = new Sight(faces.map((f) => f.p)), out: OutsideFace[] = [], shows = faces.map((f) => sight.sides(f.p, way(f.p)));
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

/** For each face, a number that those joined to it by their corners have too. */
function joined(faces: readonly OutsideFace[]): number[] {
  const ids = new Map<string, number>(), up: number[] = [];
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const own = faces.map(({ p }) => {
    const [a, b, c] = p.map((q) => {
      const key = q.map((v) => Math.round(v / WELD)).join();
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

interface Look { wall: Colour; roof: Colour }
/** Its blocks, the faces that hold together, each with the colours that most of its walls and roofs have. Its other walls are blocks of their own. */
function blocksOf(faces: readonly OutsideFace[], paint: (c: Colour) => Colour): { look: Look; faces: OutsideFace[] }[] {
  const whole = joined(faces), blocks = new Map<number, OutsideFace[]>(), out: { look: Look; faces: OutsideFace[] }[] = [];
  faces.forEach((f, i) => { const b = blocks.get(whole[i]); if (b) b.push(f); else blocks.set(whole[i], [f]); });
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
function palette(faces: readonly OutsideFace[], light: number): (c: Colour) => Colour {
  const areas = new Map<string, { c: Colour; area: number }>();
  for (const f of faces) { const key = f.colour.join(), a = areas.get(key); if (a) a.area += areaOf(f.p); else areas.set(key, { c: f.colour, area: areaOf(f.p) }); }
  const kept: Colour[] = [], as = new Map<string, Colour>();
  for (const [key, { c }] of [...areas].sort(([, a], [, b]) => b.area - a.area)) {
    let own = kept.find((k) => Math.hypot(k[0] - c[0], k[1] - c[1], k[2] - c[2]) < SAME);
    if (!own) kept.push(own = c);
    as.set(key, own.map((v) => Math.round(Math.min(255, v * light))) as unknown as Colour);
  }
  return (c) => as.get(c.join())!;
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
