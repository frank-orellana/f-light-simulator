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
import { wallCorner } from './facades';
import { wallMesh } from './houses';
import type { Pool } from './pool';

const PARTS = 8;
/** So many corners are worked out at a time (buildQueue.ts Job). */
const STEP = 1500;
/** A face turned up more than this is roof. */
const ROOF = 0.35;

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
  x: number; z: number; buildings: Placed[];
  /** Built when first wanted; empty: it has none. */
  meshes: Partial<Record<Kind, readonly Mesh[]>>;
  /** What each waits in the build queue by. */
  keys: Record<Kind, object>;
}

interface Within { reach: number; itself: number; detail: number; long: number }
export interface CityMeshes {
  /** What they are made of. */
  readonly city: CityTile;
  /** The buildings themselves within `itself` (m) of the eye and what stands for them beyond; the small parts only within `detail`; past `reach` the skyline, of what is tall or `long` (m). */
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
  const width = rect.x1 - rect.x0, depth = rect.z1 - rect.z0, half = Math.max(width, depth) / PARTS / 2;
  const parts = Array.from({ length: PARTS * PARTS }, (_, i): Part => ({
    x: rect.x0 + (i % PARTS + 0.5) * width / PARTS, z: rect.z0 + (Math.floor(i / PARTS) + 0.5) * depth / PARTS,
    buildings: [], meshes: {}, keys: { near: {}, small: {}, far: {} },
  }));
  for (const b of city.buildings) {
    const x = rect.x0 + b.u * width, z = rect.z0 + b.v * depth;
    const at = Math.min(PARTS - 1, Math.floor(b.v * PARTS)) * PARTS + Math.min(PARTS - 1, Math.floor(b.u * PARTS));
    parts[at].buildings.push({ b, x, z, ground: b.sea ? sea : heightAt(x, z) });
  }
  /** long: how long its buildings are at least, unless tall. */
  const sky: { meshes?: readonly Mesh[]; long?: number; key: object } = { key: {} };
  function* buildSky(long: number) {
    if (gone || sky.long === long) return;
    const x = (rect.x0 + rect.x1) / 2, z = (rect.z0 + rect.z1) / 2, data = yield* meshData(parts.flatMap((p) => p.buildings).filter(({ b }) => isLandmark(b, long)), x, z, KINDS.far.faces, foundation);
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
    const data = yield* meshData(part.buildings, part.x, part.z, KINDS[kind].faces, foundation);
    if (gone) return;
    part.meshes[kind] = data ? [cityMesh(`${KINDS[kind].name}@${name}/${parts.indexOf(part)}`, scene, material, part.x, part.z, data, pool)] : [];
    part.meshes[kind].forEach(changed);
    wanted();
  }
  return {
    city,
    show(x, z, within) {
      const { reach, itself, detail, long } = within;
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
          const away = Math.hypot(Math.max(0, Math.abs(x - part.x) - half), Math.max(0, Math.abs(z - part.z) - half));
          const kind: Kind = away < itself ? 'near' : 'far', other = kind === 'near' ? 'far' : 'near';
          const need: Kind[] = away < detail ? [kind, 'small'] : [kind];
          for (const k of need) if (!part.meshes[k]) { builds.add(part.keys[k], () => build(part, k)); whole = false; }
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

/** Whether a building shows from kilometres away: tall, or this long (m), as a terminal or a part of a long bridge is. */
function isLandmark(b: CityBuilding, long: number) {
  if (b.tall > LANDMARK) return true;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < b.points.length; i += 3) { x0 = Math.min(x0, b.points[i]); x1 = Math.max(x1, b.points[i]); z0 = Math.min(z0, b.points[i + 2]); z1 = Math.max(z1, b.points[i + 2]); }
  return Math.max(x1 - x0, z1 - z0) > long && b.tall > 8;
}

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
    const p = b.points, used = new Int32Array(p.length / 3).fill(-1);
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
      let from = Infinity;
      for (let i = 0; i < c.length; i++) from = Math.min(from, tx * p[3 * c[i]] + tz * p[3 * c[i] + 2]);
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
        wallCorner(start + tx * px + tz * pz - from, py, length, b.tall, wall ? b.facade : 'plain', walls, 4 * n);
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
  return { ...inOrderOfUse({ positions, normals, colours, walls }, n, arranged.indices), arranged };
}

/** Corners in the order they are first used, those of the walls that face one way together: phones'
 * GPUs work them out some neighbours at a time, wanted or not. The indices are changed to it in place. */
function inOrderOfUse({ positions, normals, colours, walls }: { positions: Float32Array; normals: Int8Array; colours: Uint8Array; walls: Int16Array }, n: number, indices: Uint16Array | Uint32Array) {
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
  return { positions: inOrder(positions, 3), normals: inOrder(normals, 4), colours: inOrder(colours, 4), walls: inOrder(walls, 4) };
}

function cityMesh(name: string, scene: Scene, material: Material, x: number, z: number, { arranged, ...data }: NonNullable<ReturnType<ReturnType<typeof meshData>['next']>['value']>, pool?: Pool) {
  const mesh = wallMesh(name, scene, material, x, z, { ...data, indices: arranged.indices }, pool);
  mesh.computeWorldMatrix(true);
  const { minimumWorld: low, maximumWorld: high } = mesh.getBoundingInfo().boundingBox;
  leaveOutAway(mesh, arranged, { x0: low.x, z0: low.z, x1: high.x, z1: high.z });
  return mesh;
}
