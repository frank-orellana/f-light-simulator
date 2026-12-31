// Global airport taxiways, aprons, and helipads streamed on the shared Web Mercator z14 grid
// (core worldAeroways.ts, baked on demand by geodata -> tiles/aeroways/14/x/y.bin in FLWA
// from OpenFreeMap / OpenStreetMap, ODbL 1.0).
//
// Each z14 tile (~1.8 km square) is drawn in at most 3 merged meshes positioned at the tile's
// centre (float32-safe under floating origin), laid on the ground's own triangles (onGround.ts): a
// large flat triangle sank into the ground between its corners, or floated over it. Positive depth bias keeps ALL ground layers behind
// vertical buildings and aircraft (zOffset 0) so aprons never bleed through terminal walls:
//   1. Apron concrete polygons  (zOffset +2.0, zOffsetUnits +30, +0.010 m)
//   2. Taxiway asphalt ribbons  (zOffset +1.5, zOffsetUnits +24, +0.028 m)
//   3. Yellow centrelines, hold-short bars & H (zOffset +1.0, zOffsetUnits +18, +0.038 m)
// Runways (+0.5 / +2..+12) sit above centrelines; local (+2.5/+36) and world (+3/+42) terrain sit below.
// Loaded tiles also register surface hit-testers into FieldMap.world so wheels roll smoothly
// on asphalt/concrete and streamed trees stay clear of taxiways and aprons.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap } from '@f-light/core/map';
import { airlinerSolids, isTaken, paintOf } from '@f-light/core/model/airliners';
import type { SceneryDetail } from '@f-light/core/settings';
import { taxiwaySigns, type HoldBar } from '@f-light/core/taxiwaySigns';
import { terrainReach } from '@f-light/core/terrain';
import { tileName, tileRect, type TileKey, type TileRect } from '@f-light/core/worldTiles';
import {
  createAerowaySurfaceChecker, decodeWorldAeroways, defaultTaxiwayWidth,
  WORLD_AEROWAY_VERSION, WORLD_AEROWAY_ZOOM, worldAerowayTilesAround, type WorldAeroways,
} from '@f-light/core/worldAeroways';
import { noShine } from './noShine';
import { Footing, type BuildQueue } from './buildQueue';
import { GroundTriangles, Laid, type GroundPart, type OnGround } from './onGround';
import { createParkedAirliners } from './parkedAirliners';
import { receiveShade } from './sceneryShade';
import { createTaxiwaySigns, signSolids } from './taxiwaySigns';
import { fetchTileFile, groundUnder } from './worldFiles';

/** Seconds between checking wanted aeroway tiles around the camera. */
const EVERY = 0.5;
/** How far around the camera to stream aeroway tiles (m). */
const REACH = 3500;
/** Maximum cached z14 aeroway tiles before least-recently-used tiles are evicted. */
const KEEP = 32;
/** Vertical offsets above ground (m): terrain < apron < taxiway pavement < centreline < runway. */
const APRON_LIFT = 0.01;
const TAXIWAY_LIFT = 0.028;
const LINE_LIFT = 0.038;
const LINE_WIDTH = 0.28;
const APRON_TILE_M = 20;
/** A hold-short bar: two whole lines, then two of dashes on the runway's side; each line, gap and dash, m. */
const HOLD_LINE = 0.3, HOLD_DASH = 0.9;

type Pt2 = [number, number];

interface TileEntry {
  tile: TileKey;
  status: 'loading' | 'ready' | 'missing';
  data?: WorldAeroways;
  /** Its hold-short bars and signs, worked out once. */
  marks?: ReturnType<typeof taxiwaySigns>;
  meshes: Mesh[];
  footing?: Footing;
  used: number;
}

/** Markings lie this near the ground, m: built again where it has moved more, at one in FOOT of their corners. */
const MOVED = 0.01, FOOT = 16;
/** ms of laying in one step of a build. */
const STEP = 1;

/** Flat shapes seen from above, not yet on the ground: x and z of each corner, and three corners a triangle. */
interface Shapes { corners: number[]; indices: number[] }
const createShapes = (): Shapes => ({ corners: [], indices: [] });

/** Its number. */
function addCorner({ corners }: Shapes, x: number, z: number): number {
  corners.push(x, z);
  return corners.length / 2 - 1;
}

/** 2D cross product (b - a) x (c - a) in (x, z). Positive = CCW (+Y upward normal in Babylon LH). */
const cross2 = (a: Pt2, b: Pt2, c: Pt2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function pointInTri(p: Pt2, a: Pt2, b: Pt2, c: Pt2): boolean {
  const c1 = cross2(a, b, p);
  const c2 = cross2(b, c, p);
  const c3 = cross2(c, a, p);
  return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
}

/** Ear-clipping triangulation for an arbitrary simple (convex or concave) 2D polygon in (x, z). */
function triangulatePolygon(rawRing: readonly Pt2[]): { pts: Pt2[]; tris: number[] } {
  const pts: Pt2[] = [];
  for (const p of rawRing) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.2) pts.push(p);
  }
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 0.2) {
    pts.pop();
  }
  if (pts.length < 3) return { pts, tris: [] };

  // Ensure CCW winding (positive signed area) so triangles face +Y.
  let area2 = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    area2 += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  }
  if (area2 < 0) pts.reverse();

  const rem = pts.map((_, i) => i);
  const tris: number[] = [];
  let guard = rem.length * rem.length + 16;

  while (rem.length > 3 && guard-- > 0) {
    let clipped = false;
    const n = rem.length;
    for (let i = 0; i < n; i++) {
      const iPrev = rem[(i + n - 1) % n];
      const iCur = rem[i];
      const iNext = rem[(i + 1) % n];
      const a = pts[iPrev], b = pts[iCur], c = pts[iNext];
      if (cross2(a, b, c) <= 1e-6) continue; // reflex or collinear
      let hasInside = false;
      for (let j = 0; j < n; j++) {
        const idx = rem[j];
        if (idx === iPrev || idx === iCur || idx === iNext) continue;
        if (pointInTri(pts[idx], a, b, c)) {
          hasInside = true;
          break;
        }
      }
      if (!hasInside) {
        tris.push(iPrev, iCur, iNext);
        rem.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) {
      // Degenerate / self-touching vertex: drop one sharp vertex and continue.
      rem.splice(0, 1);
    }
  }
  if (rem.length === 3 && cross2(pts[rem[0]], pts[rem[1]], pts[rem[2]]) > 1e-6) {
    tris.push(rem[0], rem[1], rem[2]);
  }
  return { pts, tris };
}

/** The points at least 0.25 m from the one before. */
function withoutShort(pts: readonly Pt2[]): Pt2[] {
  return pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) >= 0.25);
}

/** Extrudes a polyline into a flat ribbon strip (miter-joined corners, optional endpoint extension). */
function appendRibbon(
  shapes: Shapes,
  pts: readonly Pt2[],
  halfWidth: number,
  endExtend: number,
): void {
  if (pts.length < 2) return;
  const work: Pt2[] = pts.map(([x, z]) => [x, z]);
  if (endExtend > 0) {
    const d0x = work[1][0] - work[0][0], d0z = work[1][1] - work[0][1];
    const l0 = Math.hypot(d0x, d0z);
    if (l0 > 1e-4) work[0] = [work[0][0] - (d0x / l0) * endExtend, work[0][1] - (d0z / l0) * endExtend];
    const last = work.length - 1;
    const d1x = work[last][0] - work[last - 1][0], d1z = work[last][1] - work[last - 1][1];
    const l1 = Math.hypot(d1x, d1z);
    if (l1 > 1e-4) work[last] = [work[last][0] + (d1x / l1) * endExtend, work[last][1] + (d1z / l1) * endExtend];
  }

  const leftIdx: number[] = [];
  const rightIdx: number[] = [];
  const n = work.length;

  for (let i = 0; i < n; i++) {
    const p = work[i];
    let rx = 0, rz = 0;
    if (i === 0) {
      const dx = work[1][0] - p[0], dz = work[1][1] - p[1];
      const l = Math.hypot(dx, dz) || 1;
      rx = (dz / l) * halfWidth;
      rz = (-dx / l) * halfWidth;
    } else if (i === n - 1) {
      const dx = p[0] - work[n - 2][0], dz = p[1] - work[n - 2][1];
      const l = Math.hypot(dx, dz) || 1;
      rx = (dz / l) * halfWidth;
      rz = (-dx / l) * halfWidth;
    } else {
      const dx1 = p[0] - work[i - 1][0], dz1 = p[1] - work[i - 1][1];
      const l1 = Math.hypot(dx1, dz1) || 1;
      const r1x = dz1 / l1, r1z = -dx1 / l1;

      const dx2 = work[i + 1][0] - p[0], dz2 = work[i + 1][1] - p[1];
      const l2 = Math.hypot(dx2, dz2) || 1;
      const r2x = dz2 / l2, r2z = -dx2 / l2;

      const mx = r1x + r2x, mz = r1z + r2z;
      const ml = Math.hypot(mx, mz);
      if (ml < 1e-3) {
        rx = r1x * halfWidth;
        rz = r1z * halfWidth;
      } else {
        const ux = mx / ml, uz = mz / ml;
        const dot = Math.max(0.55, ux * r1x + uz * r1z); // clamp miter on sharp bends
        const miter = halfWidth / dot;
        rx = ux * miter;
        rz = uz * miter;
      }
    }
    leftIdx.push(addCorner(shapes, p[0] - rx, p[1] - rz));
    rightIdx.push(addCorner(shapes, p[0] + rx, p[1] + rz));
  }

  for (let i = 0; i + 1 < n; i++) {
    const l0 = leftIdx[i], r0 = rightIdx[i], l1 = leftIdx[i + 1], r1 = rightIdx[i + 1];
    shapes.indices.push(l0, r0, r1, l0, r1, l1);
  }
}

/** Appends a disc centred at (x, z). */
function appendDisc(shapes: Shapes, x: number, z: number, radius: number, sides = 18): void {
  const center = addCorner(shapes, x, z);
  const ring: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    ring.push(addCorner(shapes, x + Math.cos(a) * radius, z + Math.sin(a) * radius));
  }
  for (let i = 0; i < sides; i++) shapes.indices.push(center, ring[i], ring[(i + 1) % sides]);
}

/** Appends a ring outline (used for helipad circle markings). */
function appendRingOutline(shapes: Shapes, x: number, z: number, innerR: number, outerR: number, sides = 24): void {
  const inner: number[] = [];
  const outer: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    inner.push(addCorner(shapes, x + ca * innerR, z + sa * innerR));
    outer.push(addCorner(shapes, x + ca * outerR, z + sa * outerR));
  }
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    shapes.indices.push(inner[i], outer[i], outer[next], inner[i], outer[next], inner[next]);
  }
}

/** The four lines across a taxiway before a runway. */
function appendHoldBar(shapes: Shapes, { x, z, heading, half }: HoldBar): void {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  const line = (row: number, from: number, to: number) => {
    const on = row * 2 * HOLD_LINE, at = (a: number): Pt2 => [x + sin * on + cos * a, z + cos * on - sin * a];
    appendRibbon(shapes, [at(from), at(to)], HOLD_LINE / 2, 0);
  };
  for (const row of [0, 1]) { line(row, -half, 0); line(row, 0, half); }
  for (const row of [2, 3]) for (let a = -half; a < half - 0.1; a += 2 * HOLD_DASH) line(row, a, Math.min(half, a + HOLD_DASH));
}

/** The box round shapes; none where there are none. */
function boxOf(all: readonly Shapes[]): TileRect {
  const box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const { corners } of all) for (let i = 0; i < corners.length; i += 2) {
    box.x0 = Math.min(box.x0, corners[i]);
    box.x1 = Math.max(box.x1, corners[i]);
    box.z0 = Math.min(box.z0, corners[i + 1]);
    box.z1 = Math.max(box.z1, corners[i + 1]);
  }
  return box;
}

/** Lays the shapes' triangles from the t-th index on, for a ms or so: the index to go on from. */
function layFrom(t: number, { corners: c, indices }: Shapes, ground: GroundTriangles, laid: Laid): number {
  const until = performance.now() + STEP;
  do {
    const p = 2 * indices[t], q = 2 * indices[t + 1], r = 2 * indices[t + 2];
    laid.triangle(ground, c[p], c[p + 1], c[q], c[q + 1], c[r], c[r + 1]);
    t += 3;
  } while (t < indices.length && performance.now() < until);
  return t;
}

/** Shades as level ground, as the paving of a runway does. */
function levelNormals(count: number): Float32Array {
  const normals = new Float32Array(count);
  for (let i = 1; i < count; i += 3) normals[i] = 1;
  return normals;
}

/** The slabs of an apron go on from tile to tile. */
function apronUvs(positions: Float32Array, cx: number, cz: number): Float32Array {
  const uvs = new Float32Array(positions.length / 3 * 2);
  for (let i = 0, k = 0; i < positions.length; i += 3) {
    uvs[k++] = (cx + positions[i]) / APRON_TILE_M;
    uvs[k++] = (cz + positions[i + 2]) / APRON_TILE_M;
  }
  return uvs;
}

/** World-aligned subtle concrete slab texture for aprons (identical across tile seams). */
function createApronTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('worldApronTex', { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#7e817d';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle slab panel variation (4x4 concrete squares per 20 m tile -> 5 m joints)
  const step = 64;
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const shade = ((gx * 7 + gy * 13) % 5) - 2;
      ctx.fillStyle = shade >= 0 ? `rgba(255,255,255,${shade * 0.012})` : `rgba(0,0,0,${-shade * 0.014})`;
      ctx.fillRect(gx * step, gy * step, step, step);
    }
  }
  ctx.strokeStyle = 'rgba(20,22,24,0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 256; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0); ctx.lineTo(i, 256);
    ctx.moveTo(0, i); ctx.lineTo(256, i);
    ctx.stroke();
  }
  tex.update(true);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

/** groundIn: the ground as it is drawn in a box. */
export function createWorldAeroways(scene: Scene, builds: BuildQueue, groundIn: (box: TileRect) => GroundPart[]) {
  const apronTex = createApronTexture(scene);
  const apronMat = new StandardMaterial('worldAerowayApron', scene);
  apronMat.diffuseTexture = apronTex;
  apronMat.specularColor = Color3.Black();
  apronMat.zOffset = 2;
  apronMat.zOffsetUnits = 30;
  receiveShade(apronMat, false);
  noShine(apronMat);
  apronMat.freeze();

  const taxiMat = new StandardMaterial('worldAerowayTaxiway', scene);
  taxiMat.diffuseColor = Color3.FromHexString('#3d4045');
  taxiMat.specularColor = Color3.Black();
  taxiMat.zOffset = 1.5;
  taxiMat.zOffsetUnits = 24;
  receiveShade(taxiMat, false);
  noShine(taxiMat);
  taxiMat.freeze();

  const lineMat = new StandardMaterial('worldAerowayLine', scene);
  lineMat.diffuseColor = Color3.FromHexString('#e5b526');
  lineMat.specularColor = Color3.Black();
  lineMat.zOffset = 1;
  lineMat.zOffsetUnits = 18;
  receiveShade(lineMat, false);
  noShine(lineMat);
  lineMat.freeze();

  const parked = createParkedAirliners(scene);
  const signs = createTaxiwaySigns(scene);
  const loaded = new Map<string, TileEntry>();
  /** Used again by each tile: one is built at a time. */
  const triangles = new GroundTriangles(), laid = new Laid();
  let map: FieldMap | undefined;
  let terrainSkip = 0;
  let defaultWidthM = 14;
  let enabled = true;
  let wait = 0;
  let clock = 0;

  function clearMeshes(entry: TileEntry) {
    for (const m of entry.meshes) m.dispose(false, false); // keep shared materials
    entry.meshes = [];
    entry.footing = undefined;
  }

  function marksOf(data: WorldAeroways, tile: TileKey) {
    const r = tileRect(map!.origin!, tile), at = ([u, v]: readonly [number, number]): Pt2 => [r.x0 + u * (r.x1 - r.x0), r.z0 + v * (r.z1 - r.z0)];
    return taxiwaySigns({
      taxiways: data.taxiways.map((t) => ({ ref: t.ref, half: (t.width > 0 ? t.width : defaultWidthM) / 2, points: t.points.map(at) })),
      aprons: data.aprons.map((a) => a.ring.map(at)), runways: map!.structures, within: r,
    });
  }

  /** A layer of a tile, one mesh; none where nothing is in it. */
  function meshOf(name: string, { positions, indices }: OnGround, material: StandardMaterial, cx: number, cz: number): Mesh {
    const data = new VertexData();
    data.positions = positions;
    data.normals = levelNormals(positions.length);
    if (material === apronMat) data.uvs = apronUvs(positions, cx, cz);
    data.indices = indices;
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.position.set(cx, 0, cz);
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    mesh.setEnabled(enabled);
    return mesh;
  }

  /** A tile's shapes: aprons and helipads, taxiways, and what is painted on them. */
  function shapesOf({ aprons, taxiways, helipads }: WorldAeroways, bars: readonly HoldBar[], r: TileRect) {
    const width = r.x1 - r.x0, depth = r.z1 - r.z0, at = ([u, v]: readonly [number, number]): Pt2 => [r.x0 + u * width, r.z0 + v * depth];
    const apron = createShapes(), pave = createShapes(), line = createShapes();
    for (const { ring } of aprons) {
      const { pts, tris } = triangulatePolygon(ring.map(at));
      if (!tris.length) continue;
      const base = apron.corners.length / 2;
      for (const [x, z] of pts) addCorner(apron, x, z);
      for (const idx of tris) apron.indices.push(base + idx);
    }
    for (const tw of taxiways) {
      const points = withoutShort(tw.points.map(at));
      const halfW = (tw.width > 0 ? tw.width : defaultWidthM) / 2;
      appendRibbon(pave, points, halfW, halfW * 0.4);
      appendRibbon(line, points, LINE_WIDTH / 2, 0);
    }
    for (const hp of helipads) {
      const [x, z] = at([hp.u, hp.v]);
      const rad = Math.max(5, hp.radius);
      appendDisc(apron, x, z, rad);
      appendRingOutline(line, x, z, rad * 0.72, rad * 0.82);
      const hHalf = rad * 0.36;
      const barW = Math.max(0.4, rad * 0.08);
      appendRibbon(line, [[x - hHalf * 0.7, z - hHalf], [x - hHalf * 0.7, z + hHalf]], barW, 0);
      appendRibbon(line, [[x + hHalf * 0.7, z - hHalf], [x + hHalf * 0.7, z + hHalf]], barW, 0);
      appendRibbon(line, [[x - hHalf * 0.7, z], [x + hHalf * 0.7, z]], barW, 0);
    }
    for (const bar of bars) appendHoldBar(line, bar);
    return { apron, pave, line };
  }

  /** Lays a tile's paving on the ground as it is now; what is there stays until all of it is ready. */
  function* buildTile(entry: TileEntry) {
    if (!map?.origin || !entry.data || !groundUnder(map, terrainSkip, entry.tile)) return;
    const activeMap = map, name = tileName(entry.tile), isGone = () => map !== activeMap || loaded.get(name) !== entry;
    const r = tileRect(activeMap.origin!, entry.tile);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const width = r.x1 - r.x0, depth = r.z1 - r.z0;
    const ground = (x: number, z: number) => heightAt(activeMap, x, z), footing = new Footing(activeMap.world?.chunksIn(r) ?? [], ground), groundAt = footing.heightAt;
    const marks = entry.marks!, shapes = shapesOf(entry.data, marks.bars, r);
    yield;

    const box = boxOf([shapes.apron, shapes.pave, shapes.line]);
    triangles.begin(box.x0, box.z0, box.x1, box.z1);
    for (const part of groundIn(box)) if (triangles.add(part)) yield;
    triangles.sort();
    yield;
    const layers: [string, Shapes, StandardMaterial, number][] = [
      ['Apron', shapes.apron, apronMat, APRON_LIFT], ['Pave', shapes.pave, taxiMat, TAXIWAY_LIFT], ['Line', shapes.line, lineMat, LINE_LIFT],
    ];
    const parts: OnGround[] = [];
    for (const [, layer, , lift] of layers) {
      laid.begin(cx, cz, lift);
      for (let t = 0; t < layer.indices.length;) {
        t = layFrom(t, layer, triangles, laid);
        yield;
      }
      const part = laid.take();
      const { positions: p } = part;
      for (let i = 0; i < p.length; i += 3 * FOOT) footing.keep(cx + p[i], cz + p[i + 2], p[i + 1] - lift);
      parts.push(part);
      yield;
    }
    if (isGone()) return;

    clearMeshes(entry);
    entry.footing = footing;
    layers.forEach(([layer, , material], i) => {
      if (parts[i].indices.length) entry.meshes.push(meshOf(`worldAero${layer}@${name}`, parts[i], material, cx, cz));
    });
    yield;

    if (isGone()) return;
    const airliners = entry.data.gates.filter(isTaken).map(({ stand }) => {
      const x = r.x0 + stand!.u * width, z = r.z0 + stand!.v * depth;
      return { x, y: groundAt(x, z) + APRON_LIFT, z, heading: stand!.heading, size: stand!.size, paint: paintOf(stand!) };
    });
    parked.set(name, airliners);
    activeMap.world?.setSolids(name, [...airliners.flatMap(airlinerSolids), ...signSolids(marks.signs, groundAt)]);
    yield;

    if (isGone()) return;
    signs.set(name, marks.signs, cx, cz, width / 2, ground);
  }

  /** Whether it was never built, or the ground under it has moved since. */
  const outdated = (entry: TileEntry) => entry.status === 'ready' && !!map
    && (!entry.footing || entry.footing.isLeft(map.world?.chunksIn(tileRect(map.origin!, entry.tile)) ?? [], (x, z) => heightAt(map!, x, z), MOVED));

  function queueBuild(entry: TileEntry) {
    if (!outdated(entry)) return;
    const here = () => loaded.get(tileName(entry.tile)) === entry;
    const build = () => builds.add(entry, () => (here() && outdated(entry) ? buildTile(entry) : undefined));
    // The signs in a frame of their own.
    if (entry.marks) build();
    else builds.add(entry, () => { if (here()) { entry.marks ??= marksOf(entry.data!, entry.tile); build(); } });
  }

  function load(tile: TileKey) {
    const name = tileName(tile), forMap = map!;
    const entry: TileEntry = { tile, status: 'loading', meshes: [], used: clock };
    loaded.set(name, entry);
    void fetchTileFile('aeroways', name, WORLD_AEROWAY_VERSION)
      .then((buf) => {
        if (map !== forMap || loaded.get(name) !== entry) return;
        if (!buf) {
          entry.status = 'missing';
          return;
        }
        try {
          entry.data = decodeWorldAeroways(buf);
          entry.status = 'ready';
          if (
            entry.data.taxiways.length
            || entry.data.aprons.length
            || entry.data.helipads.length
          ) {
            const rect = tileRect(forMap.origin!, tile);
            forMap.world?.setSurface(name, createAerowaySurfaceChecker(entry.data, rect, defaultWidthM));
          }
          queueBuild(entry);
        } catch {
          entry.status = 'missing';
        }
      })
      .catch(() => {
        if (loaded.get(name) === entry) entry.status = 'missing';
      });
  }

  function drop(name: string) {
    const entry = loaded.get(name);
    if (entry) clearMeshes(entry);
    parked.set(name, []);
    signs.set(name, [], 0, 0, 0, () => 0);
    map?.world?.clearSurface(name);
    map?.world?.setSolids(name, []);
    loaded.delete(name);
  }

  return {
    /** The parked airliners that cast shadows, and a number that goes up when they change. */
    casters: parked.casters,
    get version() { return parked.version; },
    setMap(next: FieldMap | undefined, scenery: SceneryDetail) {
      parked.setScenery(scenery);
      signs.setScenery(scenery);
      if (next === map) return;
      for (const name of [...loaded.keys()]) drop(name);
      map = next?.origin ? next : undefined;
      terrainSkip = map?.terrain ? terrainReach(map.terrain) : 0;
      let maxRwyWidth = 0;
      if (map) {
        for (const s of map.structures) {
          if (s.kind === 'runway') maxRwyWidth = Math.max(maxRwyWidth, s.width);
        }
      }
      defaultWidthM = defaultTaxiwayWidth(maxRwyWidth);
      wait = 0;
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      parked.setEnabled(on);
      signs.setEnabled(on);
      for (const entry of loaded.values()) {
        for (const m of entry.meshes) m.setEnabled(on);
      }
    },
    update(dt: number, x: number, z: number) {
      if (!map) return;
      parked.update(x, z);
      clock += dt;
      if ((wait -= dt) > 0) return;
      wait = EVERY;
      signs.update(x, z);
      const wanted = worldAerowayTilesAround(map.origin!, x, z, REACH, WORLD_AEROWAY_ZOOM);
      const active = new Set<string>();
      for (const tile of wanted) {
        const name = tileName(tile);
        active.add(name);
        const entry = loaded.get(name);
        if (!entry) {
          if (groundUnder(map, terrainSkip, tile)) load(tile);
        } else {
          entry.used = clock;
          queueBuild(entry);
          for (const m of entry.meshes) m.setEnabled(enabled);
        }
      }
      for (const [name, entry] of loaded) {
        if (!active.has(name)) {
          for (const m of entry.meshes) m.setEnabled(false);
        }
      }
      if (loaded.size > KEEP) {
        const old = [...loaded.entries()].filter(([name]) => !active.has(name)).sort((a, b) => a[1].used - b[1].used);
        for (const [name] of old.slice(0, loaded.size - KEEP)) drop(name);
      }
    },
    dispose() {
      for (const name of [...loaded.keys()]) drop(name);
      parked.dispose();
      signs.dispose();
      apronMat.dispose(true, false);
      apronTex.dispose();
      taxiMat.dispose();
      lineMat.dispose();
    },
  };
}
