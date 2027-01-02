// A city's own 3D model of its buildings (core cityModels.ts) as meshes: each streamed tile's in
// PARTS x PARTS of them, so that what is out of sight is not drawn, with the small parts
// (chimneys, plant on roofs, parapets) apart, drawn only near by. Far away a simpler shape
// stands for each, and beyond that only the large ones, a tile's in one mesh: the skyline. Each part is built when first in reach, on its own: a whole tile held a frame for 150 ms.
import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { LANDMARK, type CityBuilding, type CityTile } from '@f-light/core/cityModels';
import { arrange, leaveOutAway, wayOf } from './awayWalls';
import type { BuildQueue } from './buildQueue';
import { laneCorner, wallCorner } from './facades';
import { wallMesh } from './houses';
import type { Pool } from './pool';

const PARTS = 8;
/** So many corners are worked out at a time (buildQueue.ts Job). */
const STEP = 1500;
/** A face turned up more than this is roof. */
const ROOF = 0.35;
/** A part with more triangles than this close by is dense: a landmark with its columns has as many as the blocks round it together. Less, and the Capitol would be a plain block from 950 m. */
const DENSE = 11_000;

interface Placed { b: CityBuilding; x: number; ground: number; z: number }
/** Which of a building's faces: from, to. */
type Range = (b: CityBuilding) => readonly [number, number];
const KINDS = {
  near: { name: 'worldCity', faces: (b) => [0, b.large] },
  small: { name: 'worldCityDetail', faces: (b) => [b.large, b.own] },
  far: { name: 'worldCityFar', faces: (b) => [b.large < b.faces.length ? b.own : 0, b.faces.length] }, // all of one that has no other shape
} satisfies Record<string, { name: string; faces: Range }>;
type Kind = keyof typeof KINDS;
interface Part {
  x: number; z: number; buildings: Placed[]; dense: boolean;
  /** Built when first wanted; empty: it has none. */
  meshes: Partial<Record<Kind, readonly Mesh[]>>;
  /** What each waits in the build queue by. */
  keys: Record<Kind, object>;
}

interface Within { reach: number; itself: number; detail: number; long: number; /** `itself` of a dense part; none: as the others. */ dense?: number }
export interface CityMeshes {
  /** What they are made of. */
  readonly city: CityTile;
  /** The buildings themselves within `itself` (m) of the eye and what stands for them beyond; the small parts only within `detail`, each by the middle of the part of the tile it is in; past `reach` the skyline, of the bridges and what is tall or `long` (m). */
  show(x: number, z: number, within: Within): void;
  hide(): void;
  /** Whether the ground is where it was built on, near enough: finer tiles are cut from coarser ones, with rounding. */
  standsOn(ground: (x: number, z: number) => number): boolean;
  /** What casts shadows: each part once. */
  casters(): readonly Mesh[];
  dispose(): void;
}
/**
 * sea: its height in the map's frame; changed: called with each new mesh, before it shows, and when what stood
 * here before is gone. before: that, of the same tile (a place's own skyline): it is drawn until all that is wanted of
 * these is built, so that there is no gap and nothing twice, and then disposed.
 */
export function cityMeshes(
  city: CityTile, rect: { x0: number; z0: number; x1: number; z1: number }, name: string, scene: Scene, material: Material, foundation: number,
  heightAt: (x: number, z: number) => number, sea: number, builds: BuildQueue, changed: (mesh?: Mesh) => void, pool?: Pool, before?: CityMeshes,
): CityMeshes {
  const width = rect.x1 - rect.x0, depth = rect.z1 - rect.z0;
  const parts = Array.from({ length: PARTS * PARTS }, (_, i): Part => ({
    x: rect.x0 + (i % PARTS + 0.5) * width / PARTS, z: rect.z0 + (Math.floor(i / PARTS) + 0.5) * depth / PARTS,
    buildings: [], dense: false, meshes: {}, keys: { near: {}, small: {}, far: {} },
  }));
  for (const b of city.buildings) {
    const x = rect.x0 + b.u * width, z = rect.z0 + b.v * depth;
    const at = Math.min(PARTS - 1, Math.floor(b.v * PARTS)) * PARTS + Math.min(PARTS - 1, Math.floor(b.u * PARTS));
    parts[at].buildings.push({ b, x, z, ground: b.sea ? sea : heightAt(x, z) });
  }
  for (const part of parts) {
    let corners = 0;
    for (const { b } of part.buildings) for (let f = 0; f < b.own; f++) corners += b.faces[f].corners.length;
    part.dense = corners > 3 * DENSE;
  }
  /** long: how long its buildings are at least, unless tall. */
  const sky: { meshes?: readonly Mesh[]; long?: number; key: object } = { key: {} };
  function* buildSky(long: number) {
    if (gone || sky.long === long) return;
    const x = (rect.x0 + rect.x1) / 2, z = (rect.z0 + rect.z1) / 2, data = yield* meshData(yield* fromAfar(parts.flatMap((p) => p.buildings).filter(({ b }) => isLandmark(b, long))), x, z, KINDS.far.faces, foundation);
    if (gone) return;
    for (const m of sky.meshes ?? []) m.dispose(false, false);
    sky.long = long;
    sky.meshes = data ? [cityMesh(`worldCitySky@${name}`, scene, material, x, z, data, pool)] : [];
    sky.meshes.forEach(changed);
    wanted();
  }
  let gone = false, wanted: () => void = () => {};
  const on = (part: Part, kind: Kind, shown: boolean) => { for (const m of part.meshes[kind] ?? []) m.setEnabled(shown); };
  const hideAll = () => { for (const m of sky.meshes ?? []) m.setEnabled(false); for (const part of parts) for (const kind of ['near', 'small', 'far'] as const) on(part, kind, false); };
  function* build(part: Part, kind: Kind) {
    if (gone || part.meshes[kind]) return;
    const data = yield* meshData(kind === 'far' ? yield* fromAfar(part.buildings) : part.buildings, part.x, part.z, KINDS[kind].faces, foundation);
    if (gone) return;
    part.meshes[kind] = data ? [cityMesh(`${KINDS[kind].name}@${name}/${parts.indexOf(part)}`, scene, material, part.x, part.z, data, pool)] : [];
    part.meshes[kind].forEach(changed);
    wanted();
  }
  return {
    city,
    show(x, z, within) {
      const { reach, detail, long } = within;
      /** Shows what there is of them; whether that is all that is wanted. */
      const showOwn = () => {
        let whole = true;
        const away = Math.hypot(Math.max(0, rect.x0 - x, x - rect.x1), Math.max(0, rect.z0 - z, z - rect.z1)), far = away > reach;
        if (far && sky.long !== long) { builds.add(sky.key, () => buildSky(long)); whole = false; }
        for (const m of sky.meshes ?? []) m.setEnabled(far);
        if (far) {
          if (sky.meshes) for (const part of parts) for (const kind of ['near', 'small', 'far'] as const) on(part, kind, false);
          return whole;
        }
        for (const part of parts) {
          if (!part.buildings.length) continue;
          const itself = (part.dense && within.dense) || within.itself;
          const away = Math.hypot(x - part.x, z - part.z); // to its middle: from its edge, what is 230 m behind that would count as near too
          const kind: Kind = away < itself ? 'near' : 'far', other = kind === 'near' ? 'far' : 'near';
          const need: Kind[] = away < detail ? [kind, 'small'] : [kind];
          // What shows in its place meanwhile can wait for all that does not.
          for (const k of need) if (!part.meshes[k]) { builds[k === 'far' && before ? 'addFar' : 'add'](part.keys[k], () => build(part, k)); whole = false; }
          on(part, kind, true);
          on(part, other, !part.meshes[kind]); // until the right one is built
          on(part, 'small', away < detail);
        }
        return whole;
      };
      wanted = () => {
        const whole = showOwn();
        if (!before) return;
        if (whole) {
          before.dispose();
          before = undefined;
          changed();
        } else {
          hideAll();
          before.show(x, z, within);
        }
      };
      wanted();
    },
    hide() {
      wanted = hideAll;
      hideAll();
      before?.hide();
    },
    standsOn: (ground) => parts.every((p) => p.buildings.every(({ b, ground: is, x, z }) => b.sea || Math.abs(is - ground(x, z)) < 0.05)),
    casters: () => before?.casters() ?? parts.flatMap((p) => p.meshes.near ?? p.meshes.far ?? []),
    dispose() {
      gone = true;
      before?.dispose();
      for (const m of sky.meshes ?? []) m.dispose(false, false);
      for (const part of parts) for (const list of Object.values(part.meshes)) for (const m of list) m.dispose(false, false); // the material is shared
    },
  };
}

/** How deep a bridge's deck is at least from afar, m: a little over a pixel at 3.5 km, 1080 lines high. What is narrower than NARROW (m), a cable or a stay, gets less: it would look like a beam. */
const DEEP = 4, NARROW = 3, DEEP_NARROW = 2.5;
/** A far shape's top and underside are simplified each by itself: their edges are up to this far from over each other, m (geodata place/solid.ts, FAR_ERROR). */
const ASIDE = 2;
/** How many tops are looked at in one go, about half a millisecond of them on the PC: a few pieces of a bridge have thousands. */
const A_STEP = 100_000;
/** Whether a building shows from kilometres away: tall, or this long (m), as a terminal is. A bridge always: it comes in pieces of any length, and without its short ones it has holes. */
function isLandmark(b: CityBuilding, long: number) {
  if (b.sea || b.tall > LANDMARK) return true;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < b.points.length; i += 3) { x0 = Math.min(x0, b.points[i]); x1 = Math.max(x1, b.points[i]); z0 = Math.min(z0, b.points[i + 2]); z1 = Math.max(z1, b.points[i + 2]); }
  return Math.max(x1 - x0, z1 - z0) > long && b.tall > 8;
}

/** What stands for buildings where the far shapes show. */
function* fromAfar(list: readonly Placed[]) {
  const all: Placed[] = [];
  for (const p of list) {
    if (p.b.sea) yield;
    all.push(p.b.sea ? { ...p, b: yield* deepDecks(p.b) } : p);
  }
  return all;
}

/**
 * A bridge whose decks are at least DEEP from top to underside. A deck of 1.6 m is less than a pixel from afar, which falls on its
 * dark side here and on its light top there: a row of dashes over the water.
 */
function* deepDecks(b: CityBuilding): Generator<void, CityBuilding> {
  const p = b.points, points = Float32Array.from(p), tops: Top[] = [], inTop = new Set<number>(), below = new Set<number>();
  for (let [f, end] = KINDS.far.faces(b); f < end; f++) {
    const c = b.faces[f].corners;
    for (let i = 0; i < c.length; i += 3) {
      const a = 3 * c[i], d = 3 * c[i + 1], e = 3 * c[i + 2], top = topOf(p, a, d, e), set = top ? inTop : below;
      if (top) tops.push(top);
      set.add(a).add(d).add(e);
    }
  }
  let looked = 0;
  for (const k of below) {
    if (inTop.has(k)) continue;
    points[k + 1] = underside(tops, p[k], p[k + 1], p[k + 2]);
    if ((looked += tops.length) > A_STEP) { looked = 0; yield; }
  }
  return { ...b, points };
}

/** A triangle that looks up: its box, where a corner may be that it is over; its first corner and the ways to the others; how deep what it covers is at least. */
type Top = Record<'x0' | 'x1' | 'y0' | 'y1' | 'z0' | 'z1' | 'x' | 'y' | 'z' | 'ux' | 'uy' | 'uz' | 'vx' | 'vy' | 'vz' | 'ny' | 'least', number>;
function topOf(p: ArrayLike<number>, a: number, d: number, e: number): Top | undefined {
  const x = p[a], y = p[a + 1], z = p[a + 2], ux = p[d] - x, uy = p[d + 1] - y, uz = p[d + 2] - z, vx = p[e] - x, vy = p[e + 1] - y, vz = p[e + 2] - z;
  const ny = ux * vz - uz * vx;
  if (!(ny > 0.7 * Math.hypot(uz * vy - uy * vz, ny, uy * vx - ux * vy))) return undefined;
  const longest = Math.max(Math.hypot(ux, uz), Math.hypot(vx, vz), Math.hypot(vx - ux, vz - uz));
  return {
    x0: x + Math.min(0, ux, vx) - ASIDE, x1: x + Math.max(0, ux, vx) + ASIDE, y0: y + Math.min(0, uy, vy) - DEEP, y1: y + Math.max(0, uy, vy),
    z0: z + Math.min(0, uz, vz) - ASIDE, z1: z + Math.max(0, uz, vz) + ASIDE, x, y, z, ux, uy, uz, vx, vy, vz, ny, least: ny > NARROW * longest ? DEEP : DEEP_NARROW,
  };
}

/** How high a corner under the lowest of the tops over it goes, m: where it is, or deeper. */
function underside(tops: readonly Top[], x: number, y: number, z: number) {
  let top = Infinity, deep = 0;
  for (const o of tops) {
    if (x < o.x0 || x > o.x1 || y < o.y0 || y > o.y1 || z < o.z0 || z > o.z1) continue; // most of them
    const dx = x - o.x, dz = z - o.z;
    let s = Math.max(0, dx * o.vz - dz * o.vx) / o.ny, t = Math.max(0, o.ux * dz - o.uz * dx) / o.ny;
    const over = Math.max(1, s + t);
    s /= over;
    t /= over;
    if (Math.hypot(s * o.ux + t * o.vx - dx, s * o.uz + t * o.vz - dz) > ASIDE) continue;
    const at = o.y + s * o.uy + t * o.vy;
    if (at <= y || at > top + 0.5) continue;
    deep = at < top - 0.5 ? o.least : Math.max(deep, o.least);
    top = Math.min(top, at);
  }
  return Math.min(y, top - deep);
}

/** The way a stretch of road runs, x and z: along the side of the smallest rectangle round it that is the longer; where it begins that way, and to the side. */
function lengthwise(p: ArrayLike<number>, corners: ArrayLike<number>) {
  let best = { x: 0, z: 1, from: 0, side: 0, length: 1, width: 1 }, least = Infinity;
  for (let i = 0; i < corners.length; i++) {
    const a = 3 * corners[i], b = 3 * corners[i % 3 === 2 ? i - 2 : i + 1], far = Math.hypot(p[b] - p[a], p[b + 2] - p[a + 2]) || 1;
    const x = (p[b] - p[a]) / far, z = (p[b + 2] - p[a + 2]) / far;
    let from = Infinity, to = -Infinity, side = Infinity, other = -Infinity;
    for (let k = 0; k < corners.length; k++) {
      const q = 3 * corners[k], along = p[q] * x + p[q + 2] * z, across = p[q + 2] * x - p[q] * z;
      from = Math.min(from, along);
      to = Math.max(to, along);
      side = Math.min(side, across);
      other = Math.max(other, across);
    }
    const length = to - from, width = other - side;
    if (length < width || length * width >= least) continue;
    least = length * width;
    best = { x, z, from, side, length, width };
  }
  return best;
}

/** Where its floors are counted from, m over the ground at its middle: on a slope its walls show on the low side down to where they meet the ground. */
function lowestFloor(points: ArrayLike<number>, foundation: number): number {
  let low = 0;
  for (let i = 1; i < points.length; i += 3) low = Math.min(low, points[i]);
  return low + foundation < -SLOPE ? low + foundation : 0;
}
/** Less of a slope than this, m, is no floor more. */
const SLOPE = 2;

function* meshData(list: readonly Placed[], x0: number, z0: number, range: Range, foundation: number) {
  let corners = 0;
  for (const { b } of list) for (let [f, end] = range(b); f < end; f++) corners += b.faces[f].corners.length;
  if (!corners) return undefined;
  // As if no two triangles shared a corner; cut to size below.
  const positions = new Float32Array(corners * 3), normals = new Int8Array(corners * 4), colours = new Uint8Array(corners * 4), walls = new Int16Array(corners * 4);
  const indices = new Uint32Array(corners);
  const ways: number[] = [], ends: number[] = [];
  let n = 0, k = 0;
  const add = ({ b, x, z, ground }: Placed) => {
    const p = b.points, used = new Int32Array(p.length / 3).fill(-1), base = b.sea ? 0 : lowestFloor(p, foundation);
    for (let [f, end] = range(b); f < end; f++) {
      const { corners: c, start, length } = b.faces[f], first = n;
      let nx = 0, ny = 0, nz = 0;
      for (let i = 0; i < c.length; i += 3) {
        const a = 3 * c[i], d = 3 * c[i + 1], e = 3 * c[i + 2];
        const ux = p[d] - p[a], uy = p[d + 1] - p[a + 1], uz = p[d + 2] - p[a + 2], vx = p[e] - p[a], vy = p[e + 1] - p[a + 1], vz = p[e + 2] - p[a + 2];
        nx += uz * vy - uy * vz;
        ny += ux * vz - uz * vx;
        nz += uy * vx - ux * vy;
      }
      const size = Math.hypot(nx, ny, nz) || 1;
      nx /= size;
      ny /= size;
      nz /= size;
      const roof = ny > ROOF, wall = Math.abs(ny) <= ROOF, flat = Math.hypot(nx, nz) || 1, tx = nz / flat, tz = -nx / flat;
      let from = Infinity, to = -Infinity;
      for (let i = 0; i < c.length; i++) {
        const along = tx * p[3 * c[i]] + tz * p[3 * c[i] + 2];
        from = Math.min(from, along);
        to = Math.max(to, along);
      }
      // The concrete of a wall by itself goes on from where it stands, or each pier of a row would have the same stains.
      if (b.facade === 'concrete' && to - from > length - 0.1) from = 0;
      const road = roof && b.facade === 'lanes' ? lengthwise(p, c) : undefined;
      for (let i = 0; i < c.length; i++) {
        const q = c[i];
        // A corner the face has already is not used twice.
        if (used[q] >= first) { indices[k++] = used[q]; continue; }
        const px = p[3 * q], py = p[3 * q + 1], pz = p[3 * q + 2];
        used[q] = n;
        indices[k++] = n;
        positions[3 * n] = x + px - x0;
        positions[3 * n + 1] = ground + (py < 0 && !b.sea ? Math.min(py, -foundation) : py);
        positions[3 * n + 2] = z + pz - z0;
        normals[4 * n] = Math.round(nx * 127);
        normals[4 * n + 1] = Math.round(ny * 127);
        normals[4 * n + 2] = Math.round(nz * 127);
        colours.set(roof ? b.roof : b.wall, 4 * n);
        colours[4 * n + 3] = roof ? 0 : 255;
        if (road) laneCorner(px * road.x + pz * road.z - road.from, pz * road.x - px * road.z - road.side, road.length, road.width, walls, 4 * n);
        else wallCorner(start + tx * px + tz * pz - from, py - base, length, b.tall - base, wall || b.facade === 'concrete' ? b.facade : 'plain', walls, 4 * n);
        n++;
      }
      ways.push(wayOf(nx, ny, nz));
      ends.push(k);
    }
  };
  let pause = STEP;
  for (const one of list) {
    add(one);
    if (k > pause) { yield; pause = k + STEP; }
  }
  yield;
  const arranged = arrange(n > 65535 ? indices : new Uint16Array(indices), ways, ends);
  yield;
  return { ...yield* inOrderOfUse({ positions, normals, colours, walls }, n, arranged.indices), arranged };
}

/** Corners in the order they are first used, those of the walls that face one way together: phones'
 * GPUs work them out some neighbours at a time, wanted or not. The indices are changed to it in place. */
function* inOrderOfUse({ positions, normals, colours, walls }: { positions: Float32Array; normals: Int8Array; colours: Uint8Array; walls: Int16Array }, n: number, indices: Uint16Array | Uint32Array) {
  const place = new Int32Array(n).fill(-1), of = new Uint32Array(n);
  let next = 0;
  for (let i = 0; i < indices.length; i++) {
    const c = indices[i];
    if (place[c] < 0) { of[next] = c; place[c] = next++; }
    indices[i] = place[c];
  }
  const inOrder = <T extends Float32Array | Int8Array | Uint8Array | Int16Array>(data: T, size: number): T => {
    const out = data.slice(0, size * n) as T;
    for (let i = 0; i < n; i++) for (let j = 0; j < size; j++) out[size * i + j] = data[size * of[i] + j];
    return out;
  };
  yield;
  const places = inOrder(positions, 3);
  yield;
  const ways = inOrder(normals, 4);
  yield;
  const paints = inOrder(colours, 4);
  yield;
  return { positions: places, normals: ways, colours: paints, walls: inOrder(walls, 4) };
}

function cityMesh(name: string, scene: Scene, material: Material, x: number, z: number, { arranged, ...data }: NonNullable<ReturnType<ReturnType<typeof meshData>['next']>['value']>, pool?: Pool) {
  const mesh = wallMesh(name, scene, material, x, z, { ...data, indices: arranged.indices }, pool);
  mesh.computeWorldMatrix(true);
  const { minimumWorld: low, maximumWorld: high } = mesh.getBoundingInfo().boundingBox;
  leaveOutAway(mesh, arranged, { x0: low.x, z0: low.z, x1: high.x, z1: high.z });
  return mesh;
}
