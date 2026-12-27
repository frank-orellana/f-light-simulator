// Terrain anywhere on Earth: tiles on the Web Mercator grid every web map uses (zoom z, column
// x from the antimeridian eastwards, row y from the north), so the same address names the
// same ground everywhere, baked once (geodata: pnpm world-terrain) and shared by every map.
// Mercator keeps shapes: each tile is about square on the ground. In a map's local frame
// (geoToLocal: x east, z north, straight lines of longitude and latitude) a tile is an
// axis-aligned rectangle.
//
// Which tiles to draw around a camera is a quadtree: a tile splits into its four children
// while the camera is close to it compared with its size, so the ground is fine nearby and
// coarse far away (tilesAround).
import type { CitySolids } from './citySolids.ts';
import { BEACH_SLOPE, geoToLocal, localToGeo, MAX_WATER_DEPTH, type GeoPoint, type Structure } from './map.ts';
import type { TerrainChunk } from './terrain.ts';
import { boresOf, type Bore } from './tunnels.ts';
import type { AerowaySurface } from './worldAeroways.ts';
import { WATER_SIDE, wetCell, type WaterTile } from './worldWater.ts';

export interface TileKey { z: number; x: number; y: number }

/** 'z/x/y', the tile's path and name. */
export const tileName = ({ z, x, y }: TileKey) => `${z}/${x}/${y}`;

/** Latitude (deg) of a tile row's northern edge at zoom z; y may be fractional. */
const rowLat = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;

/** The tile holding this place at zoom z. Latitudes past Mercator's ±85.05° are clamped. */
export function tileOf(lat: number, lon: number, z: number): TileKey {
  const n = 2 ** z;
  const phi = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
  const x = Math.floor((lon + 180) / 360 * n);
  const y = Math.floor((1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2 * n);
  return { z, x: ((x % n) + n) % n, y: Math.min(n - 1, Math.max(0, y)) };
}

/** A tile's edges in degrees. */
export function tileBounds({ z, x, y }: TileKey) {
  const n = 2 ** z;
  return { west: x / n * 360 - 180, east: (x + 1) / n * 360 - 180, north: rowLat(y, z), south: rowLat(y + 1, z) };
}

/** Those worked out for a place: the same few hundred are asked for again and again as it is flown over. */
const rects = new WeakMap<GeoPoint, Map<string, TileRect>>();
const RECTS = 4000;
export type TileRect = Readonly<{ x0: number; z0: number; x1: number; z1: number }>;

/** A tile in a map's local frame: metres east (x) and north (z) of its origin. */
export function tileRect(origin: GeoPoint, tile: TileKey): TileRect {
  let known = rects.get(origin);
  if (!known) rects.set(origin, known = new Map());
  const name = tileName(tile);
  let rect = known.get(name);
  if (rect) return rect;
  if (known.size >= RECTS) known.clear();
  known.set(name, rect = edgesOf(origin, tile));
  return rect;
}
function edgesOf(origin: GeoPoint, tile: TileKey): TileRect {
  const { west, east, south, north } = tileBounds(tile);
  const [x0, z0] = geoToLocal(origin, south, west);
  const [x1, z1] = geoToLocal(origin, north, east);
  return { x0, z0, x1, z1 };
}

export interface TileChoice {
  /** The coarsest tiles, always drawn, and the finest any place gets. */
  minZoom: number;
  maxZoom: number;
  /** How far around the camera to cover, m. */
  reach: number;
  /** A tile splits while the camera is closer than this many of its sides. */
  split: number;
}

/**
 * A high-detail streaming zone in a map's local frame (m): tiles overlapping this circle
 * may split deeper than WORLD_TILES.maxZoom (up to MAX_DETAIL_ZOOM = 19) when the camera is
 * close, streaming sharper terrain and regional imagery on demand without inflating place.json.
 */
export interface DetailZone {
  name?: string;
  x: number;
  z: number;
  radius: number;
  /** Maximum tile zoom inside this zone (14 = ~1.8 km / ~3.5 m/px; 15 = ~900 m / ~1.7 m/px). */
  maxZoom: number;
}

/** Photos can split further than Terrarium. Finer meshes reuse the z15 elevation grid. */
export const MAX_TERRAIN_ZOOM = 15;
export const MAX_DETAIL_ZOOM = 19;

/**
 * A high-detail zone drawn as a polygon in a map's local frame (m), for places a circle fits
 * badly (an airport, a skyline and harbour islands, without the open sea between): tiles
 * meeting it may split down to maxZoom, as in a DetailZone.
 */
export interface DetailPolygon {
  name?: string;
  /** Corners [x, z], in order round it (either way), at least three. */
  points: readonly (readonly [number, number])[];
  maxZoom: number;
}

/** A painted high-detail tile: tiles inside or around it may split down to maxZoom (at most its own zoom). */
export interface DetailTile extends TileKey { maxZoom: number }

/** Where world tiles may split past TileChoice.maxZoom: circles, polygons and painted tiles. */
export interface DetailAreas {
  zones?: readonly DetailZone[];
  polygons?: readonly DetailPolygon[];
  tiles?: readonly DetailTile[];
}

/** Whether the point x, z is inside the polygon (even-odd rule). */
function insidePolygon(points: DetailPolygon['points'], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i], [xj, zj] = points[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether segments a-b and c-d cross or touch. */
function segmentsMeet(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
  const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  const d1 = side(cx, cz, dx, dz, ax, az), d2 = side(cx, cz, dx, dz, bx, bz);
  const d3 = side(ax, az, bx, bz, cx, cz), d4 = side(ax, az, bx, bz, dx, dz);
  if (d1 !== d2 && d3 !== d4) return true;
  const on = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) =>
    Math.min(px, qx) <= rx && rx <= Math.max(px, qx) && Math.min(pz, qz) <= rz && rz <= Math.max(pz, qz);
  return (d1 === 0 && on(cx, cz, dx, dz, ax, az)) || (d2 === 0 && on(cx, cz, dx, dz, bx, bz))
    || (d3 === 0 && on(ax, az, bx, bz, cx, cz)) || (d4 === 0 && on(ax, az, bx, bz, dx, dz));
}

/** Whether a polygon and a rectangle (x0 < x1, z0 < z1) share any ground. */
export function polygonMeetsRect(points: DetailPolygon['points'], r: { x0: number; z0: number; x1: number; z1: number }) {
  if (points.some(([x, z]) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)) return true;
  if (insidePolygon(points, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2)) return true;
  const corners = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    for (let k = 0; k < 4; k++) {
      const [cx, cz] = corners[k], [dx, dz] = corners[(k + 1) % 4];
      if (segmentsMeet(points[j][0], points[j][1], points[i][0], points[i][1], cx, cz, dx, dz)) return true;
    }
  }
  return false;
}

/** Whether tile a is inside tile b, or b inside a (one holds the other, or they are the same). */
export function tilesNest(a: TileKey, b: TileKey) {
  const [fine, coarse] = a.z >= b.z ? [a, b] : [b, a], shift = fine.z - coarse.z;
  return Math.floor(fine.x / 2 ** shift) === coarse.x && Math.floor(fine.y / 2 ** shift) === coarse.y;
}

/**
 * The world's terrain: zoom 9 tiles (about 60 km at 40°, for high above) to zoom 13 (3.6 km,
 * a sample every 28 m), drawn as far as the cameras see (12 km). Places that matter bring
 * finer ground of their own (FieldMap.terrainFile).
 */
export const WORLD_TILES: TileChoice = { minZoom: 9, maxZoom: 13, reach: 12000, split: 1.5 };
/**
 * Coarse global fallback zoom levels (finest first) consulted when native z9 tiles are not
 * baked for a region: z6 (~460 km, server/CDN) and z3 (~3,700 km, bundled offline ~2 MB).
 * The renderer synthesizes z9 chunks from the finest available coarse ancestor so WORLD_TILES
 * stays at z9+ (avoiding flat-Earth projection distortion across huge tiles).
 */
export const COARSE_ZOOMS = [6, 3] as const;
/** By which rules the world's photo tiles are made (geodata cleanPhoto.ts): also in their addresses, as browsers keep those of before. */
export const WORLD_PHOTO_VERSION = 1;
/** Samples a side of a world tile at most: 2^k + 1. */
export const TILE_K = 7;

/** Ancestor of tile at targetZoom (<= tile.z). */
export function ancestorTile(tile: TileKey, targetZoom: number): TileKey {
  const dz = tile.z - targetZoom;
  if (dz <= 0) return tile;
  return { z: targetZoom, x: tile.x >> dz, y: tile.y >> dz };
}

/**
 * Synthesizes a child tile's TerrainChunk (2^k + 1 samples a side) by bilinearly sampling
 * its sub-rectangle inside a coarser ancestor tile's TerrainChunk (e.g. z6 or z3 -> z9).
 */
export function sampleSubChunk(ancestor: TileKey, chunk: TerrainChunk, child: TileKey, k = 6): TerrainChunk {
  const dz = child.z - ancestor.z;
  if (dz <= 0) return chunk;
  const scale = 1 / 2 ** dz;
  const dx = child.x - (ancestor.x << dz);
  const dy = child.y - (ancestor.y << dz);
  const v0 = 1 - (dy + 1) * scale;
  const outSize = 2 ** k + 1, outMax = outSize - 1;
  const heights = new Float32Array(outSize * outSize);
  const { size, heights: src } = chunk, n = size - 1;
  for (let row = 0; row < outSize; row++) {
    const v = v0 + (row / outMax) * scale;
    const fz = Math.min(n, Math.max(0, v * n));
    const iz = Math.min(n - 1, Math.floor(fz));
    const tz = fz - iz;
    for (let col = 0; col < outSize; col++) {
      const u = (dx + col / outMax) * scale;
      const fx = Math.min(n, Math.max(0, u * n));
      const ix = Math.min(n - 1, Math.floor(fx));
      const tx = fx - ix;
      const at = iz * size + ix;
      const south = src[at] + (src[at + 1] - src[at]) * tx;
      const north = src[at + size] + (src[at + size + 1] - src[at + size]) * tx;
      heights[row * outSize + col] = south + (north - south) * tz;
    }
  }
  return { size: outSize, heights };
}

/** The finest zoom a tile (r: its rectangle) may split down to: maxZoom, or more where it meets a detail area. */
export function detailCap({ zones, polygons, tiles }: DetailAreas, tile: TileKey, r: { x0: number; z0: number; x1: number; z1: number }, maxZoom: number): number {
  const deeper = (cap: number, zoom: number) => Math.max(cap, Math.min(MAX_DETAIL_ZOOM, Math.floor(zoom)));
  let cap = maxZoom;
  if (zones?.length) {
    for (let i = 0; i < zones.length; i++) {
      const zInfo = zones[i];
      const zdx = Math.max(r.x0 - zInfo.x, 0, zInfo.x - r.x1);
      const zdz = Math.max(r.z0 - zInfo.z, 0, zInfo.z - r.z1);
      if (Math.hypot(zdx, zdz) <= zInfo.radius) cap = deeper(cap, zInfo.maxZoom);
    }
  }
  if (polygons) for (const p of polygons) if (p.maxZoom > cap && polygonMeetsRect(p.points, r)) cap = deeper(cap, p.maxZoom);
  if (tiles) for (const t of tiles) if (t.maxZoom > cap && tilesNest(tile, t)) cap = deeper(cap, Math.min(t.maxZoom, t.z));
  return cap;
}

/**
 * The tiles to draw around a camera at x, z in the map's local frame, height metres above
 * the ground: they cover reach around it without gaps or overlaps, each as fine as its
 * distance asks (TileChoice.split), at most maxZoom (or a higher zoom inside any overlapping
 * DetailZone, DetailPolygon or painted DetailTile, capped at MAX_DETAIL_ZOOM).
 */
export function tilesAround(
  origin: GeoPoint,
  x: number,
  z: number,
  height: number,
  choice: TileChoice,
  detail?: readonly DetailZone[] | DetailAreas,
): TileKey[] {
  const { minZoom, maxZoom, reach, split } = choice;
  const areas: DetailAreas = Array.isArray(detail) ? { zones: detail } : (detail ?? {}) as DetailAreas;
  const out: TileKey[] = [];
  const visit = (tile: TileKey) => {
    const r = tileRect(origin, tile);
    const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
    if (Math.hypot(dx, dz) > reach) return; // out of reach
    const cap = detailCap(areas, tile, r, maxZoom);
    const side = r.x1 - r.x0;
    if (tile.z < cap && Math.hypot(dx, dz, height) < split * side) {
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) visit({ z: tile.z + 1, x: tile.x * 2 + i, y: tile.y * 2 + j });
    } else out.push(tile);
  };
  // The coarsest tiles around the camera: as many as reach needs.
  const [lat, lon] = localToGeo(origin, x, z);
  const centre = tileOf(lat, lon, minZoom);
  const n = 2 ** minZoom;
  const side = tileRect(origin, centre);
  const across = Math.ceil(reach / Math.min(side.x1 - side.x0, side.z1 - side.z0)) + 1;
  for (let j = -across; j <= across; j++) {
    const y = centre.y + j;
    if (y < 0 || y >= n) continue;
    for (let i = -across; i <= across; i++) visit({ z: minZoom, x: (((centre.x + i) % n) + n) % n, y });
  }
  return out;
}


/** Ground at most this high above sea level is sea, m (the terrain tools clamp the sea to 0). */
export const SEA_LEVEL = 0.05;

interface GroundTile { x0: number; z0: number; x1: number; z1: number; chunk: TerrainChunk }
interface WetTile { x0: number; z0: number; x1: number; z1: number; water: WaterTile }

/** Fast spatial hit-tester returning a streamed paved/aeroway surface at (x, z), if any. */
export type WorldSurfaceChecker = (x: number, z: number, margin?: number) => AerowaySurface | undefined;

/**
 * The world tiles' ground for the physics: the tiles the renderer shows (never overlapping),
 * so the ground flown into is the ground seen. Heights in the map's frame (above its origin).
 */
export class WorldGround {
  private tiles = new Map<string, GroundTile>();
  private surfaces = new Map<string, WorldSurfaceChecker>();
  private last?: GroundTile;
  private readonly wet = new Map<string, WetTile>();
  private readonly surfaceRevisions = new Map<string, number>();
  readonly origin: GeoPoint;
  private readonly boxes = new Map<string, readonly Structure[]>();
  /** The buildings of a city's own model that are loaded, to fly into. */
  city?: CitySolids;
  /** The tunnels through it (tunnels.ts). */
  readonly bores: readonly Bore[];
  constructor(origin: GeoPoint) {
    this.origin = origin;
    this.bores = boresOf(origin);
  }

  /**
   * The ground shown in a rectangle: what stands there has to move only when these change. (A
   * count of all changes had every tree and house built again for a tile far away.)
   */
  chunksIn(r: { x0: number; z0: number; x1: number; z1: number }): TerrainChunk[] {
    const out: TerrainChunk[] = [];
    for (const t of this.tiles.values()) if (t.x0 < r.x1 && t.x1 > r.x0 && t.z0 < r.z1 && t.z1 > r.z0) out.push(t.chunk);
    return out;
  }

  /** What stands on a tile, or a part of what does, and can be flown into (parked airliners, buildings); none: it is gone. */
  setSolids(name: string, solids: readonly Structure[]) {
    if (solids.length) this.boxes.set(name, solids);
    else if (!this.boxes.delete(name)) return;
    this.solidsVersion++;
  }

  /** All of them, by the name they were given. */
  get solids(): ReadonlyMap<string, readonly Structure[]> { return this.boxes; }
  /** Another number whenever one changes. */
  solidsVersion = 0;

  /** Another number whenever a tile's streamed aeroway surface changes. */
  surfaceRevision(name: string): number {
    return this.surfaceRevisions.get(name) ?? 0;
  }

  show(tile: TileKey, chunk: TerrainChunk) {
    this.tiles.set(tileName(tile), { ...tileRect(this.origin, tile), chunk });
  }

  hide(tile: TileKey) {
    if (this.tiles.get(tileName(tile)) === this.last) this.last = undefined;
    this.tiles.delete(tileName(tile));
  }

  /** Registers a streamed aeroway surface hit-tester for a tile (taxiways, aprons, helipads). */
  setSurface(name: string, checker: WorldSurfaceChecker) {
    this.surfaces.set(name, checker);
    this.surfaceRevisions.set(name, this.surfaceRevision(name) + 1);
  }

  /** Removes a previously registered aeroway surface hit-tester. */
  clearSurface(name: string) {
    if (this.surfaces.delete(name)) this.surfaceRevisions.set(name, this.surfaceRevision(name) + 1);
  }

  /** Streamed paved surface (taxiway/apron/helipad) at x, z, or undefined if none covers it. */
  surfaceAt(x: number, z: number, margin = 0): AerowaySurface | undefined {
    for (const check of this.surfaces.values()) {
      const hit = check(x, z, margin);
      if (hit) return hit;
    }
    return undefined;
  }

  /** Ground height at x, z, or undefined where no tile is shown. */
  heightAt(x: number, z: number): number | undefined {
    let t = this.last;
    if (!t || x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) {
      t = undefined;
      for (const r of this.tiles.values()) {
        if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) {
          t = r;
          break;
        }
      }
      if (!t) return undefined;
      this.last = t;
    }
    const { size, heights } = t.chunk, n = size - 1;
    const fx = (x - t.x0) / (t.x1 - t.x0) * n, fz = (z - t.z0) / (t.z1 - t.z0) * n;
    const ix = Math.min(n - 1, Math.floor(fx)), iz = Math.min(n - 1, Math.floor(fz));
    const tx = fx - ix, tz = fz - iz, at = iz * size + ix;
    const south = heights[at] + (heights[at + 1] - heights[at]) * tx;
    const north = heights[at + size] + (heights[at + size + 1] - heights[at + size]) * tx;
    return south + (north - south) * tz - this.origin.elevation;
  }

  /** A tile's lakes, rivers and sea; none: they are gone. */
  setWater(tile: TileKey, water: WaterTile | undefined) {
    if (water) this.wet.set(tileName(tile), { ...tileRect(this.origin, tile), water });
    else this.wet.delete(tileName(tile));
  }

  /** How deep the water at x, z is, m (0: dry), by how far the shore is; undefined where no tile of water is loaded. */
  waterDepthAt(x: number, z: number): number | undefined {
    for (const { x0, z0, x1, z1, water } of this.wet.values()) {
      if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
      const cell = (x1 - x0) / WATER_SIDE, i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / (z1 - z0) * WATER_SIDE);
      if (!wetCell(water, i, j)) return 0;
      const dry = (a: number, b: number) => a >= 0 && b >= 0 && a < WATER_SIDE && b < WATER_SIDE && !wetCell(water, a, b);
      let k = 1;
      while (k * cell * BEACH_SLOPE < MAX_WATER_DEPTH && !dry(i - k, j) && !dry(i + k, j) && !dry(i, j - k) && !dry(i, j + k)) k++;
      return Math.min(MAX_WATER_DEPTH, k * cell * BEACH_SLOPE);
    }
    return undefined;
  }

  /** Whether ground this high (map frame) is the sea. */
  isSea(height: number) {
    return height <= SEA_LEVEL - this.origin.elevation;
  }
}

/** Cells a side of a tile of its full detail. */
const FULL_CELLS = 128;
/**
 * How far the strip below a tile's edges hangs, m, over the gaps to its neighbours: deeper on coarser ground,
 * which is off by more. side: the tile's, m; size: its heights a side. Two a side is no coarse ground but level,
 * stored small: by its cells the sea's hung a kilometre down, a wall that was drawn over the land before it.
 */
export const skirtDepth = (side: number, size: number) => Math.max(6, side / (size === 2 ? FULL_CELLS : size - 1) / 4);
