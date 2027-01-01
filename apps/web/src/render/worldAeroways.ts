// Global airport taxiways, aprons, and helipads streamed on the shared Web Mercator z14 grid
// (core worldAeroways.ts, baked on demand by geodata -> tiles/aeroways/14/x/y.bin in FLWA
// from OpenFreeMap / OpenStreetMap, ODbL 1.0).
//
// Each z14 tile (~1.8 km square) is drawn in at most 3 merged meshes positioned at the tile's
// centre (float32-safe under floating origin), laid on the ground's own triangles (onGround.ts): a
// large flat triangle sank into the ground between its corners, or floated over it. Positive depth bias keeps ALL ground layers behind
// vertical buildings and aircraft (zOffset 0) so aprons never bleed through terminal walls:
//   1. Apron concrete polygons  (zOffsetUnits +30)
//   2. Taxiway asphalt ribbons  (zOffsetUnits +24)
//   3. Yellow centrelines, hold-short bars & H (zOffsetUnits +18)
// Each also lies a fraction of a millimetre over the one before (onGround.ts, LIFTS). The lines are never thinner than a pixel (thinLines.ts).
// Runways (+12) sit above centrelines; local (+2.5 slopes, +36) and world (+3, +42) terrain sit below. None of these has an offset by its
// slope (zOffset): laid on the ground, it is cut into slivers here and there, for which the GPU works out far too steep a slope, and they went
// behind the ground: rows of single light pixels that blinked as the camera moved.
// Loaded tiles also register surface hit-testers into FieldMap.world so wheels roll smoothly
// on asphalt/concrete and streamed trees stay clear of taxiways and aprons.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap, type Structure } from '@f-light/core/map';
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
import { createLines, createShapes, GroundTriangles, joined, Laid, layShapes, LIFTS, slabTop, type GroundPart, type OnGround, type Shapes } from './onGround';
import { createParkedAirliners } from './parkedAirliners';
import { ribbonOf } from './ribbon';
import { receiveShade } from './sceneryShade';
import { Seams } from './seams';
import { standInFor } from './standIns';
import { createTaxiwaySigns, signSolids } from './taxiwaySigns';
import { SIDE, thinLines } from './thinLines';
import { AEROWAY_REACH } from '@f-light/core/startTiles';
import { fetchTileFile, groundUnder, isDue, later, type Asked } from './worldFiles';
import type { createWorldPiers } from './worldPiers';

/** Seconds between checking wanted aeroway tiles around the camera. */
const EVERY = 0.5;
/** Maximum cached z14 aeroway tiles before least-recently-used tiles are evicted. */
const KEEP = 32;
const LINE_WIDTH = 0.28;
const APRON_TILE_M = 20;
/** A hold-short bar: two whole lines, then two of dashes on the runway's side; each line, gap and dash, m. */
const HOLD_LINE = 0.3, HOLD_DASH = 0.9;

type Pt2 = [number, number];

interface TileEntry extends Asked {
  tile: TileKey;
  status: 'loading' | 'ready' | 'missing';
  data?: WorldAeroways;
  /** Its hold-short bars and signs, worked out once. */
  marks?: ReturnType<typeof taxiwaySigns>;
  meshes: Mesh[];
  footing?: Footing;
  /** Of each helipad, the height of the pier it is on, if any; and the piers' version then. */
  decks?: (number | undefined)[];
  decksOf?: number;
  used: number;
}

/** Markings lie this near the ground, m: built again where it has moved more. */
const MOVED = 0.01;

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

/** Each point at least 0.25 m from the one kept before. */
function withoutShort(points: readonly Pt2[]): Pt2[] {
  const kept: Pt2[] = [];
  for (const p of points) if (!kept.length || Math.hypot(p[0] - kept[kept.length - 1][0], p[1] - kept[kept.length - 1][1]) >= 0.25) kept.push(p);
  return kept;
}

/** A line as a ribbon halfWidth to each side, each end endExtend longer. */
function appendRibbon(shapes: Shapes, points: readonly Pt2[], halfWidth: number, endExtend: number): void {
  if (points.length < 2) return;
  const line = [...points], last = line.length - 1;
  const longer = ([ax, az]: Pt2, [bx, bz]: Pt2): Pt2 => { const by = endExtend / Math.hypot(ax - bx, az - bz); return [ax + (ax - bx) * by, az + (az - bz) * by]; };
  if (endExtend > 0) [line[0], line[last]] = [longer(line[0], line[1]), longer(line[last], line[last - 1])];
  for (const { from, to } of ribbonOf(line, halfWidth)) {
    const base = addCorner(shapes, ...from.left);
    for (const [x, z] of [from.right, to.right, to.left]) addCorner(shapes, x, z);
    shapes.indices.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
    if (shapes.sides) for (const [{ left, right }, first] of [[from, -1], [to, 1]] as const) {
      const x = (right[0] - left[0]) / 2, z = (right[1] - left[1]) / 2;
      shapes.sides.push(x, z, first, x, z, -first);
    }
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
    const half = (outerR - innerR) / 2;
    shapes.sides?.push(ca * half, sa * half, -1, ca * half, sa * half, 1);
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

/** The ground's tiles under a tile and beside it: the paving's edge at a seam goes down to those. */
const tilesUnder = (map: FieldMap, { x0, z0, x1, z1 }: TileRect) => map.world?.chunksIn({ x0: x0 - 1, z0: z0 - 1, x1: x1 + 1, z1: z1 + 1 }) ?? [];

/** groundIn: the ground as it is drawn in a box. */
export function createWorldAeroways(scene: Scene, builds: BuildQueue, groundIn: (box: TileRect) => GroundPart[], piers: Pick<ReturnType<typeof createWorldPiers>, 'version' | 'deckAt'>) {
  const apronTex = createApronTexture(scene);
  const apronMat = new StandardMaterial('worldAerowayApron', scene);
  apronMat.diffuseTexture = apronTex;
  apronMat.specularColor = Color3.Black();
  apronMat.zOffsetUnits = 30;
  receiveShade(apronMat, false);
  noShine(apronMat);
  apronMat.freeze();

  const taxiMat = new StandardMaterial('worldAerowayTaxiway', scene);
  taxiMat.diffuseColor = Color3.FromHexString('#3d4045');
  taxiMat.specularColor = Color3.Black();
  taxiMat.zOffsetUnits = 24;
  receiveShade(taxiMat, false);
  noShine(taxiMat);
  taxiMat.freeze();

  const lineMat = new StandardMaterial('worldAerowayLine', scene);
  lineMat.diffuseColor = Color3.FromHexString('#e5b526');
  lineMat.specularColor = Color3.Black();
  lineMat.zOffsetUnits = 18;
  thinLines(lineMat);
  receiveShade(lineMat, false);
  noShine(lineMat);
  lineMat.freeze();
  standInFor(scene, apronMat, { uvs: true, shadows: true });
  standInFor(scene, taxiMat, { shadows: true });
  standInFor(scene, lineMat, { shadows: true });

  const parked = createParkedAirliners(scene, builds);
  const signs = createTaxiwaySigns(scene);
  const loaded = new Map<string, TileEntry>();
  /** Used again by each tile: a job begun runs to its end before the next (BuildQueue). */
  const triangles = new GroundTriangles(new Seams()), laid = new Laid(false);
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
  function meshOf(name: string, { positions, indices, sides }: OnGround, material: StandardMaterial, cx: number, cz: number): Mesh {
    const data = new VertexData();
    data.positions = positions;
    data.normals = levelNormals(positions.length);
    if (material === apronMat) data.uvs = apronUvs(positions, cx, cz);
    data.indices = indices;
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    if (material === lineMat) {
      mesh.setVerticesData(SIDE, sides, false, 3);
      mesh.alphaIndex = 1; // after the streets, before all else seen through
    }
    mesh.material = material;
    mesh.position.set(cx, 0, cz);
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    mesh.setEnabled(enabled);
    return mesh;
  }

  /** A tile's shapes: aprons and helipads, taxiways, and what is painted on them. In steps, as an apron's outline may take ms to cut up. */
  function* shapesOf({ aprons, taxiways, helipads }: WorldAeroways, bars: readonly HoldBar[], r: TileRect, decks: readonly (Structure | undefined)[]) {
    const width = r.x1 - r.x0, depth = r.z1 - r.z0, at = ([u, v]: readonly [number, number]): Pt2 => [r.x0 + u * width, r.z0 + v * depth];
    const apron = createShapes(), pave = createShapes(), line = createLines();
    /** Those on a pier. */
    const padApron = createShapes(), padLine = createLines();
    for (const { ring } of aprons) {
      const { pts, tris } = triangulatePolygon(ring.map(at));
      if (!tris.length) continue;
      const base = apron.corners.length / 2;
      for (const [x, z] of pts) addCorner(apron, x, z);
      for (const idx of tris) apron.indices.push(base + idx);
      yield;
    }
    for (const tw of taxiways) {
      const points = withoutShort(tw.points.map(at));
      const halfW = (tw.width > 0 ? tw.width : defaultWidthM) / 2;
      appendRibbon(pave, points, halfW, halfW * 0.4);
      appendRibbon(line, points, LINE_WIDTH / 2, 0);
    }
    helipads.forEach((hp, i) => {
      const [x, z] = at([hp.u, hp.v]);
      const rad = Math.max(5, hp.radius);
      const on = decks[i] ? padLine : line;
      appendDisc(decks[i] ? padApron : apron, x, z, rad);
      appendRingOutline(on, x, z, rad * 0.72, rad * 0.82);
      const hHalf = rad * 0.36;
      const barW = Math.max(0.4, rad * 0.08);
      appendRibbon(on, [[x - hHalf * 0.7, z - hHalf], [x - hHalf * 0.7, z + hHalf]], barW, 0);
      appendRibbon(on, [[x + hHalf * 0.7, z - hHalf], [x + hHalf * 0.7, z + hHalf]], barW, 0);
      appendRibbon(on, [[x - hHalf * 0.7, z], [x + hHalf * 0.7, z]], barW, 0);
    });
    for (const bar of bars) appendHoldBar(line, bar);
    return { apron, pave, line, padApron, padLine };
  }

  /** The piers that a tile's helipads are on. */
  const decksUnder = ({ data, tile }: TileEntry) => {
    const r = tileRect(map!.origin!, tile);
    return data!.helipads.map(({ u, v }) => piers.deckAt(r.x0 + u * (r.x1 - r.x0), r.z0 + v * (r.z1 - r.z0)));
  };

  /** Lays a tile's paving on the ground as it is now; what is there stays until all of it is ready. */
  function* buildTile(entry: TileEntry) {
    if (!map?.origin || !entry.data || !groundUnder(map, terrainSkip, entry.tile)) return;
    const activeMap = map, name = tileName(entry.tile), isGone = () => map !== activeMap || loaded.get(name) !== entry;
    const r = tileRect(activeMap.origin!, entry.tile);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const width = r.x1 - r.x0, depth = r.z1 - r.z0;
    const ground = (x: number, z: number) => heightAt(activeMap, x, z);
    const decksOf = piers.version, decks = decksUnder(entry);
    const marks = entry.marks!, shapes = yield* shapesOf(entry.data, marks.bars, r, decks);
    yield;

    const layers: [string, Shapes, StandardMaterial, number][] = [
      ['Apron', shapes.apron, apronMat, LIFTS.apron], ['Pave', shapes.pave, taxiMat, LIFTS.taxiway], ['Line', shapes.line, lineMat, LIFTS.line],
    ];
    const now = { tiles: () => tilesUnder(activeMap, r), partsIn: groundIn, heightAt: ground };
    const done = yield* layShapes(layers.map(([, layer, , lift]) => ({ shapes: layer, lift })), cx, cz, now, triangles, laid);
    if (!done || isGone()) return; // not done: asked for again by update
    const { parts, footing } = done, groundAt = footing.heightAt;
    yield;

    // A pad on a pier lies on its deck alone: not on the water beside it, nor on what is under it.
    const slabs = [...new Set(decks)].flatMap((deck) => (deck ? [slabTop(deck)] : []));
    if (slabs.length) {
      const pads = yield* layShapes([{ shapes: shapes.padApron, lift: LIFTS.apron }, { shapes: shapes.padLine, lift: LIFTS.line }], cx, cz, { ...now, partsIn: () => slabs }, triangles, laid);
      if (!pads) return;
      parts[0] = joined(parts[0], pads.parts[0]);
      parts[2] = joined(parts[2], pads.parts[1]);
    }

    if (isGone()) return;
    clearMeshes(entry);
    entry.footing = footing;
    entry.decks = decks.map((deck) => deck?.top);
    entry.decksOf = decksOf;
    layers.forEach(([layer, , material], i) => {
      if (parts[i].indices.length) entry.meshes.push(meshOf(`worldAero${layer}@${name}`, parts[i], material, cx, cz));
    });
    yield;

    if (isGone()) return;
    const airliners = entry.data.gates.filter(isTaken).map(({ stand }) => {
      const x = r.x0 + stand!.u * width, z = r.z0 + stand!.v * depth;
      return { x, y: groundAt(x, z) + LIFTS.apron, z, heading: stand!.heading, size: stand!.size, paint: paintOf(stand!) };
    });
    parked.set(name, airliners);
    activeMap.world?.setSolids(name, [...airliners.flatMap(airlinerSolids), ...signSolids(marks.signs, groundAt)]);
    yield;

    if (isGone()) return;
    if (marks.signs.length) yield* signs.makeReady();
    if (isGone()) return;
    signs.set(name, marks.signs, cx, cz, width / 2, ground);
  }

  /** Whether a helipad's pier has come, gone or moved since it was built. */
  const onOtherDecks = (entry: TileEntry) => {
    if (!entry.data?.helipads.length || entry.decksOf === piers.version) return false;
    if (decksUnder(entry).some((deck, i) => deck?.top !== entry.decks?.[i])) return true;
    entry.decksOf = piers.version;
    return false;
  };

  /** Whether it was never built, or the ground or pier under it has moved since. */
  const outdated = (entry: TileEntry) => entry.status === 'ready' && !!map
    && (!entry.footing || onOtherDecks(entry) || entry.footing.isLeft(tilesUnder(map, tileRect(map.origin!, entry.tile)), (x, z) => heightAt(map!, x, z), MOVED));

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
        entry.status = 'missing';
        entry.again = later(clock);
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
      const wanted = worldAerowayTilesAround(map.origin!, x, z, AEROWAY_REACH, WORLD_AEROWAY_ZOOM);
      const active = new Set<string>();
      for (const tile of wanted) {
        const name = tileName(tile);
        active.add(name);
        const entry = loaded.get(name);
        if (!entry || isDue(entry, clock)) {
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
