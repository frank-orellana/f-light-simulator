// Global airport taxiways, aprons, and helipads streamed on the shared Web Mercator z14 grid
// (core worldAeroways.ts, baked on demand by geodata -> tiles/aeroways/14/x/y.bin in FLWA
// from OpenFreeMap / OpenStreetMap, ODbL 1.0).
//
// Each z14 tile (~1.8 km square) is drawn in at most 3 merged meshes positioned at the tile's
// centre (float32-safe under floating origin). Positive depth bias keeps ALL ground layers behind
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
import { terrainReach, type TerrainChunk } from '@f-light/core/terrain';
import { tileName, tileRect, type TileKey } from '@f-light/core/worldTiles';
import {
  createAerowaySurfaceChecker, decodeWorldAeroways, defaultTaxiwayWidth,
  WORLD_AEROWAY_VERSION, WORLD_AEROWAY_ZOOM, worldAerowayTilesAround, type WorldAeroways,
} from '@f-light/core/worldAeroways';
import { noShine } from './noShine';
import { Footing, type BuildQueue } from './buildQueue';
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
/** Max segment length (m) before subdividing a taxiway polyline to follow terrain slope cleanly. */
const MAX_SEG_M = 35;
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

/** Markings lie this near the ground, m: built again where it has moved more. */
const MOVED = 0.01;

interface MeshBuf {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function createBuf(): MeshBuf {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function pushVert(buf: MeshBuf, x: number, y: number, z: number, u: number, v: number): number {
  const idx = buf.positions.length / 3;
  buf.positions.push(x, y, z);
  buf.normals.push(0, 1, 0);
  buf.uvs.push(u, v);
  return idx;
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

/** Subdivides long polyline segments so extruded ribbons hug terrain slope smoothly. */
function subdividePolyline(pts: readonly Pt2[], maxSegM: number): Pt2[] {
  if (pts.length < 2) return [...pts];
  const out: Pt2[] = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.25) continue;
    const steps = Math.max(1, Math.ceil(len / maxSegM));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** Extrudes a polyline into a flat ribbon strip (miter-joined corners, optional endpoint extension). */
function appendRibbon(
  buf: MeshBuf,
  pts: readonly Pt2[],
  halfWidth: number,
  endExtend: number,
  cx: number,
  cz: number,
  lift: number,
  groundAt: (x: number, z: number) => number,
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
    const lx = p[0] - rx, lz = p[1] - rz;
    const rxp = p[0] + rx, rzp = p[1] + rz;
    const yL = groundAt(lx, lz) + lift;
    const yR = groundAt(rxp, rzp) + lift;
    leftIdx.push(pushVert(buf, lx - cx, yL, lz - cz, lx / APRON_TILE_M, lz / APRON_TILE_M));
    rightIdx.push(pushVert(buf, rxp - cx, yR, rzp - cz, rxp / APRON_TILE_M, rzp / APRON_TILE_M));
  }

  for (let i = 0; i + 1 < n; i++) {
    const l0 = leftIdx[i], r0 = rightIdx[i], l1 = leftIdx[i + 1], r1 = rightIdx[i + 1];
    buf.indices.push(l0, r0, r1, l0, r1, l1);
  }
}

/** Appends a flat horizontal disc (+Y normal) centred at (x, z). */
function appendDisc(
  buf: MeshBuf,
  x: number,
  z: number,
  radius: number,
  cx: number,
  cz: number,
  lift: number,
  groundAt: (x: number, z: number) => number,
  sides = 18,
): void {
  const y0 = groundAt(x, z) + lift;
  const center = pushVert(buf, x - cx, y0, z - cz, x / APRON_TILE_M, z / APRON_TILE_M);
  const ring: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const px = x + Math.cos(a) * radius;
    const pz = z + Math.sin(a) * radius;
    ring.push(pushVert(buf, px - cx, groundAt(px, pz) + lift, pz - cz, px / APRON_TILE_M, pz / APRON_TILE_M));
  }
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    // CCW in (x, z) for +Y normal: center -> ring[i] -> ring[next]
    buf.indices.push(center, ring[i], ring[next]);
  }
}

/** Appends a flat ring outline (used for helipad circle markings). */
function appendRingOutline(
  buf: MeshBuf,
  x: number,
  z: number,
  innerR: number,
  outerR: number,
  cx: number,
  cz: number,
  lift: number,
  groundAt: (x: number, z: number) => number,
  sides = 24,
): void {
  const inner: number[] = [];
  const outer: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const ix = x + ca * innerR, iz = z + sa * innerR;
    const ox = x + ca * outerR, oz = z + sa * outerR;
    inner.push(pushVert(buf, ix - cx, groundAt(ix, iz) + lift, iz - cz, 0, 0));
    outer.push(pushVert(buf, ox - cx, groundAt(ox, oz) + lift, oz - cz, 0, 0));
  }
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    buf.indices.push(inner[i], outer[i], outer[next], inner[i], outer[next], inner[next]);
  }
}

/** The four lines across a taxiway before a runway. */
function appendHoldBar(buf: MeshBuf, { x, z, heading, half }: HoldBar, cx: number, cz: number, groundAt: (x: number, z: number) => number): void {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  const line = (row: number, from: number, to: number) => {
    const on = row * 2 * HOLD_LINE, at = (a: number): Pt2 => [x + sin * on + cos * a, z + cos * on - sin * a];
    appendRibbon(buf, [at(from), at(to)], HOLD_LINE / 2, 0, cx, cz, LINE_LIFT, groundAt);
  };
  for (const row of [0, 1]) { line(row, -half, 0); line(row, 0, half); }
  for (const row of [2, 3]) for (let a = -half; a < half - 0.1; a += 2 * HOLD_DASH) line(row, a, Math.min(half, a + HOLD_DASH));
}

function buildMesh(name: string, buf: MeshBuf, scene: Scene, material: StandardMaterial, cx: number, cz: number, enabled: boolean): Mesh | undefined {
  if (!buf.indices.length) return undefined;
  const data = new VertexData();
  data.positions = buf.positions;
  data.normals = buf.normals;
  data.uvs = buf.uvs;
  data.indices = buf.indices;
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

export function createWorldAeroways(scene: Scene, builds: BuildQueue) {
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

  function buildTileMeshes(entry: TileEntry) {
    if (!map?.origin || !entry.data) return;
    if (!groundUnder(map, terrainSkip, entry.tile)) return;
    clearMeshes(entry);

    const activeMap = map;
    const r = tileRect(activeMap.origin!, entry.tile);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const width = r.x1 - r.x0, depth = r.z1 - r.z0;
    const ground = (x: number, z: number) => heightAt(activeMap, x, z), footing = new Footing(activeMap.world?.chunksIn(r) ?? [], ground), groundAt = footing.heightAt;

    const apronBuf = createBuf();
    const paveBuf = createBuf();
    const lineBuf = createBuf();

    // 1. Aprons
    for (const apron of entry.data.aprons) {
      const worldRing: Pt2[] = apron.ring.map(([u, v]) => [r.x0 + u * width, r.z0 + v * depth]);
      const { pts, tris } = triangulatePolygon(worldRing);
      if (!tris.length) continue;
      const base = apronBuf.positions.length / 3;
      for (const [x, z] of pts) {
        pushVert(apronBuf, x - cx, groundAt(x, z) + APRON_LIFT, z - cz, x / APRON_TILE_M, z / APRON_TILE_M);
      }
      for (const idx of tris) apronBuf.indices.push(base + idx);
    }

    // 2. Taxiways (uniform pavement slab + separate yellow centreline)
    for (const tw of entry.data.taxiways) {
      const worldPts: Pt2[] = tw.points.map(([u, v]) => [r.x0 + u * width, r.z0 + v * depth]);
      const dense = subdividePolyline(worldPts, MAX_SEG_M);
      if (dense.length < 2) continue;
      const halfW = (tw.width > 0 ? tw.width : defaultWidthM) / 2;
      appendRibbon(paveBuf, dense, halfW, halfW * 0.4, cx, cz, TAXIWAY_LIFT, groundAt);
      appendRibbon(lineBuf, dense, LINE_WIDTH / 2, 0, cx, cz, LINE_LIFT, groundAt);
    }

    // 3. Helipads (concrete pad + yellow circle + H marking)
    for (const hp of entry.data.helipads) {
      const x = r.x0 + hp.u * width;
      const z = r.z0 + hp.v * depth;
      const rad = Math.max(5, hp.radius);
      appendDisc(apronBuf, x, z, rad, cx, cz, TAXIWAY_LIFT, groundAt);
      appendRingOutline(lineBuf, x, z, rad * 0.72, rad * 0.82, cx, cz, LINE_LIFT, groundAt);
      const hHalf = rad * 0.36;
      const barW = Math.max(0.4, rad * 0.08);
      appendRibbon(lineBuf, [[x - hHalf * 0.7, z - hHalf], [x - hHalf * 0.7, z + hHalf]], barW, 0, cx, cz, LINE_LIFT, groundAt);
      appendRibbon(lineBuf, [[x + hHalf * 0.7, z - hHalf], [x + hHalf * 0.7, z + hHalf]], barW, 0, cx, cz, LINE_LIFT, groundAt);
      appendRibbon(lineBuf, [[x - hHalf * 0.7, z], [x + hHalf * 0.7, z]], barW, 0, cx, cz, LINE_LIFT, groundAt);
    }

    const marks = entry.marks!;
    for (const bar of marks.bars) appendHoldBar(lineBuf, bar, cx, cz, groundAt);

    entry.footing = footing;

    const name = tileName(entry.tile);
    const meshes: Mesh[] = [];
    const mApron = buildMesh(`worldAeroApron@${name}`, apronBuf, scene, apronMat, cx, cz, enabled);
    if (mApron) meshes.push(mApron);
    const mPave = buildMesh(`worldAeroPave@${name}`, paveBuf, scene, taxiMat, cx, cz, enabled);
    if (mPave) meshes.push(mPave);
    const mLine = buildMesh(`worldAeroLine@${name}`, lineBuf, scene, lineMat, cx, cz, enabled);
    if (mLine) meshes.push(mLine);
    entry.meshes = meshes;
    const airliners = entry.data.gates.filter(isTaken).map(({ stand }) => {
      const x = r.x0 + stand!.u * width, z = r.z0 + stand!.v * depth;
      return { x, y: groundAt(x, z) + APRON_LIFT, z, heading: stand!.heading, size: stand!.size, paint: paintOf(stand!) };
    });
    parked.set(name, airliners);
    activeMap.world?.setSolids(name, [...airliners.flatMap(airlinerSolids), ...signSolids(marks.signs, groundAt)]);
    signs.set(name, marks.signs, cx, cz, width / 2, ground);
  }

  /** Whether it was never built, or the ground under it has moved since. */
  const outdated = (entry: TileEntry) => entry.status === 'ready' && !!map
    && (!entry.footing || entry.footing.isLeft(map.world?.chunksIn(tileRect(map.origin!, entry.tile)) ?? [], (x, z) => heightAt(map!, x, z), MOVED));

  function queueBuild(entry: TileEntry) {
    if (!outdated(entry)) return;
    const here = () => loaded.get(tileName(entry.tile)) === entry;
    const build = () => builds.add(entry, () => { if (here() && outdated(entry)) buildTileMeshes(entry); });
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
