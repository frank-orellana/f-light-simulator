import { ancestorTile, localToGeo, MAX_DETAIL_ZOOM, MAX_TERRAIN_ZOOM, polygonMeetsRect, tileName, tileOf, tileRect, TIER_MAX_ZOOM, WORLD_TILES, type GeoPoint, type TileKey } from './simCore.ts';
import type { PlaceDetailPolygon, PlaceDetailZone, PlaceTier } from './manifest.ts';
import type { RunwayAxes } from './recipes.ts';
import type { PlaceKind } from './settings.ts';

type Point = [number, number];
export interface SharpArea {
  shape: 'circle' | 'polygon' | 'paint';
  zoom: number;
  bundled: boolean;
  /** Suggested areas can match the original ring resolution. Manual zooms use full tiles. */
  metresPerPixel?: number;
  /** Circle centre and rim, polygon vertices or one point per painted tile. */
  points: Point[];
}

/** Starting footprints use the same axes and resolved spots as the builder. */
export function starterAreas(kind: PlaceKind, tier: PlaceTier, axes: RunwayAxes[],
  spots: Record<string, { start: number[]; pilot?: number[] }>, fromSpotsOnly = false): SharpArea[] {
  const areas: SharpArea[] = [];
  const hero = tier === 'hero';
  const low = Math.min(TIER_MAX_ZOOM[tier], kind === 'field' || kind === 'nature' ? 17 : 19);
  // Match the standard pilot, near and far crops on High. Hero keeps maximum resolution.
  const sides: Record<number, number> = { 18: 600, 16: 2000, 15: 5000 };
  const resolution = (zoom: number) => {
    const side = tier === 'high' && sides[zoom];
    return side ? { metresPerPixel: side / 2048 } : {};
  };
  const circle = (x: number, z: number, r: number, zoom: number, bundled = true) => {
    areas.push({ shape: 'circle', zoom, bundled, ...(bundled && resolution(zoom)), points: [[x, z], [x + r, z]] });
  };
  for (const { start, pilot } of Object.values(spots)) {
    for (const p of [start, pilot]) {
      if (!p || areas.some(a => Math.hypot(a.points[0][0] - p[0], a.points[0][1] - p[2]) < 1)) continue;
      circle(p[0], p[2], kind === 'nature' ? 400 : 150, low);
    }
  }
  if (fromSpotsOnly || kind === 'field') return areas;
  if (kind === 'airport') {
    let reach = 0;
    for (const r of axes) {
      const [x, z] = r.centre, sin = Math.sin(r.heading), cos = Math.cos(r.heading);
      const point = (a: number, b: number): Point => [x + a * sin + b * cos, z + a * cos - b * sin];
      const half = r.length / 2;
      reach = Math.max(reach, Math.hypot(...point(half, 0)), Math.hypot(...point(-half, 0)));
      for (const [extra, width, zoom] of [[300, 75, low], [600, 600, hero ? 17 : 16]]) {
        const h = half + extra;
        areas.push({ shape: 'polygon', bundled: true, zoom, ...resolution(zoom), points: [point(-h, -width), point(h, -width), point(h, width), point(-h, width)] });
      }
    }
    circle(0, 0, Math.max(hero ? 5000 : 3000, reach + 1200), 15, false);
  } else if (kind === 'city') {
    circle(0, 0, 2000, 17);
    circle(0, 0, 8000, 15, false);
  } else {
    areas.push({ shape: 'polygon', bundled: true, zoom: 15, ...resolution(15), points: [[-10000, -7500], [10000, -7500], [10000, 7500], [-10000, 7500]] });
    circle(0, 0, 20000, 14, false);
  }
  return areas;
}

function hasArea(points: Point[]) {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i], [a, b] = points[(i + 1) % points.length];
    twice += x * b - z * a;
  }
  return Math.abs(twice) > 0.01;
}

export function validAreas(areas: SharpArea[]) {
  return Array.isArray(areas) && areas.length <= 100 && areas.every(a => a && typeof a.bundled === 'boolean'
    && (a.metresPerPixel === undefined || (Number.isFinite(a.metresPerPixel) && a.metresPerPixel > 0))
    && Number.isInteger(a.zoom) && a.zoom >= 13 && a.zoom <= MAX_DETAIL_ZOOM
    && Array.isArray(a.points) && a.points.length <= 512
    && a.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isFinite(n) && Math.abs(n) <= 30000))
    && (a.shape === 'circle' ? a.points.length === 2 && radius(a.points) > 0
      : a.shape === 'polygon' ? a.points.length >= 3 && hasArea(a.points) : a.shape === 'paint' && a.points.length > 0));
}
const radius = ([[x, z], [a, b]]: Point[]) => Math.hypot(a - x, b - z);

/** Compile the same coverage for the builder and its estimate. Walk from coarse to fine
 * so a large shape hits the package limit before enumerating millions of leaf tiles. */
export function planAreas(origin: GeoPoint, areas: SharpArea[], tier: PlaceTier = 'high', native?: number, localReach = 0, intermediate = false) {
  if (!validAreas(areas)) throw new Error('Invalid sharp areas');
  const photos = new Map<string, TileKey>(), terrain = new Map<string, TileKey>();
  const zones: PlaceDetailZone[] = [], polygons: PlaceDetailPolygon[] = [], painted = new Map<string, TileKey>();
  const photoPixels = new Map<string, number>();
  function add(t: TileKey, area: SharpArea, level: number) {
    if (t.z === level || intermediate) {
      const name = tileName(t);
      if (photos.size >= 4096 && !photos.has(name)) throw new Error('Sharp areas exceed 4096 tiles');
      photos.set(name, t);
      // Adding an intermediate level must not change an explicitly chosen photo.
      if (t.z === level) {
        let pixels = t.z === native ? 256 : 512;
        if (area.metresPerPixel) {
          const rect = tileRect(origin, t);
          pixels = Math.min(pixels, Math.max(256, Math.ceil((rect.x1 - rect.x0) / area.metresPerPixel)));
        }
        photoPixels.set(name, Math.max(pixels, photoPixels.get(name) ?? 0));
      }
    }
    // Match worldTerrain.insideLocal. The local ground and physics already use
    // terrain.bin there. Keep every boundary-crossing tile and its coarser parents.
    if (t.z > MAX_TERRAIN_ZOOM) return;
    if (localReach > 0) {
      const r = tileRect(origin, t);
      if (r.x0 >= -localReach && r.x1 <= localReach && r.z0 >= -localReach && r.z1 <= localReach) return;
    }
    terrain.set(tileName(t), t);
  }
  const at = (p: Point, zoom: number) => tileOf(...localToGeo(origin, ...p), zoom);
  for (const a of areas) {
    const bundle = a.bundled && native !== undefined;
    const maxZoom = Math.min(a.zoom, TIER_MAX_ZOOM[tier], bundle ? native : MAX_DETAIL_ZOOM);
    if (a.shape === 'paint') {
      for (const p of a.points) {
        const tile = at(p, maxZoom);
        painted.set(tileName(tile), tile);
        if (bundle) for (let z = WORLD_TILES.minZoom; z <= maxZoom; z++) add(ancestorTile(tile, z), a, maxZoom);
      }
      continue;
    }
    const [x, z] = a.points[0], r = a.shape === 'circle' ? radius(a.points) : 0;
    if (r) zones.push({ x, z, radius_m: r, maxZoom });
    else polygons.push({ points: a.points, maxZoom });
    if (!bundle) continue;
    const visit = (t: TileKey) => {
      const b = tileRect(origin, t);
      if (r ? Math.hypot(Math.max(0, b.x0 - x, x - b.x1), Math.max(0, b.z0 - z, z - b.z1)) > r
        : !polygonMeetsRect(a.points, b)) return;
      add(t, a, maxZoom);
      if (t.z < maxZoom) for (const i of [0, 1]) for (const j of [0, 1]) visit({ z: t.z + 1, x: t.x * 2 + i, y: t.y * 2 + j });
    };
    const xs = a.points.map(p => p[0]), zs = a.points.map(p => p[1]);
    const root = WORLD_TILES.minZoom;
    const nw = at([Math.min(...xs) - r, Math.max(...zs) + r], root);
    const se = at([Math.max(...xs) + r, Math.min(...zs) - r], root);
    if (nw.x > se.x) throw new Error('Sharp areas cannot cross the antimeridian');
    for (let i = nw.x; i <= se.x; i++) for (let j = nw.y; j <= se.y; j++) visit({ z: root, x: i, y: j });
  }
  if (intermediate) {
    for (const key of photos.keys()) if (!photoPixels.has(key)) photoPixels.set(key, 512);
  } else {
    // Propagate full coverage up across skipped zooms. A selected parent
    // already contributes its quadrant, so never count it a second time.
    const counts = new Map<string, number>();
    const redundant = new Set<string>();
    function cover(t: TileKey) {
      if (t.z <= WORLD_TILES.minZoom) return;
      const parent = ancestorTile(t, t.z - 1), key = tileName(parent);
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      if (count !== 4) return;
      if (photos.has(key)) redundant.add(key);
      else cover(parent);
    }
    for (const t of photos.values()) cover(t);
    for (const key of redundant) {
      photos.delete(key);
      photoPixels.delete(key);
    }
  }
  return { photos: [...photos.values()], photoPixels, terrain: [...terrain.values()], zones, polygons, painted: [...painted.values()] };
}
