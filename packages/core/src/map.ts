// Field maps: the ground around an airfield (real terrain from a file, or flat with hills
// beyond as a backdrop), with trees and structures. Plain data and pure functions, so the renderer and the physics read the
// same map, and maps can later come from files (see TODO "Maps as data"). The maps
// themselves: town.ts, marshfield.ts; the list of them: maps.ts.
import type { Street } from './streetFile.ts';
import type { SpotKind } from './aircraft.ts';
import type { Door, RoofPaint, WallPaint } from './hangars.ts';
import type { RoofShape } from './roofs.ts';
import type { MapObjects } from './props.ts';
import type { SpawnOptions } from './flightModel.ts';
import type { Vec3 } from './math.ts';
import type { SolidShape } from './solidShape.ts';
import { terrainHeight, terrainReach, type Terrain } from './terrain.ts';
import { WorldGround, type DetailPolygon, type DetailTile, type DetailZone } from './worldTiles.ts';

export interface Tree { x: number; z: number; height: number }
/**
 * A tree from a map's tree file. kind: shape + 2 x place, shape 0 broadleaf or 1 conifer,
 * place 0 upland, 1 swamp or 2 scrub (treeFile.ts, TREE_SPECIES).
 */
export interface FileTree extends Tree {
  kind: number;
  /** 0 to 255, the file's own: the tree's looks come from it, not from its place in the list. */
  seed?: number;
}

/**
 * Whether the tree at this place in its list is among the share drawn far away at a lower
 * scenery detail (near the camera and the aircraft every tree is, and every tree is solid).
 * The same trees each time, so the far forest does not change as the camera moves.
 */
export function treeShown(index: number, share: number) {
  if (share >= 1) return true;
  const v = Math.sin((index + 0.75) * 12.9898) * 43758.5453;
  return v - Math.floor(v) < share;
}

/** What wheels roll on: see SURFACES in world.ts. */
/** Water is the terrain's only, trees are trees': anything touching either has crashed. */
export type SurfaceKind = 'grass' | 'asphalt' | 'concrete' | 'water' | 'tree';

export type RunwayMarkingKind = 'precision' | 'nonprecision' | 'basic';

export interface VgsiSpec {
  kind: 'papi' | 'vasi';
  boxes: 2 | 4;
  side: 'left' | 'right';
  /** Nominal visual glide path angle in degrees (typically 3.0). */
  angle_deg: number;
}

export interface RunwayEndMeta {
  /** Runway end designation, e.g. '06', '24', '15L'. */
  id: string;
  /** Displaced threshold distance inward from this physical end, m. */
  displacedThreshold_m: number;
  /** Runway marking class (precision TDZ bars, non-precision aiming points, or basic visual). */
  marking?: RunwayMarkingKind;
  /** Visual glide slope indicator (PAPI / VASI) beside this end's touchdown zone. */
  vgsi?: VgsiSpec;
  /** Approach lighting system code (e.g. 'MALSR', 'ALSF2', 'ODALS'). */
  approachLights?: string;
  /** Runway End Identifier Lights present. */
  reil?: boolean;
  /** ILS / Localizer type if equipped (e.g. 'ILS', 'LOC'). */
  ils?: string;
  /** Right-hand traffic pattern on this runway end. */
  rightTraffic?: boolean;
}

export interface RunwayOverlayMeta {
  /** Runway identifier, e.g. '06/24'. */
  id: string;
  /** [startEnd (-z), farEnd (+z)] along the runway's heading. */
  ends: readonly [RunwayEndMeta, RunwayEndMeta];
  /** Runway edge lighting intensity, if lighted. */
  edgeLights?: 'high' | 'medium' | 'low';
}

export interface AirportFrequency {
  type: string;
  description?: string;
  mhz: number;
}

export interface AirportNavaid {
  ident: string;
  name: string;
  type: string;
  mhz?: number;
  khz?: number;
  lat: number;
  lon: number;
  x: number;
  z: number;
}

export interface AirportMeta {
  /** Magnetic variation in degrees (east positive, west negative). */
  magVar_deg?: number;
  /** Tower type code (e.g. 'ATCT', 'NON-ATCT'). */
  towerType?: string;
  /** Rotating beacon lens color code (e.g. 'WG'). */
  beacon?: string;
  /** Windsock location in map-local metres (plus segmented circle flag). */
  windsock?: { x: number; z: number; segmentedCircle?: boolean };
  /** Published airport radio frequencies (CTAF, Tower, Ground, ATIS...). */
  frequencies?: AirportFrequency[];
  /** Nearby radio navigation aids (VOR, VORTAC, NDB, DME). */
  navaids?: AirportNavaid[];
}

/**
 * A solid box standing on the field: a runway's pavement, an apron, a hangar, a building.
 * Aircraft land on its top and crash into its sides. Metres, in world axes.
 */
export interface Structure {
  /** What it is, for the renderer: how it looks. */
  kind: 'runway' | 'taxiway' | 'apron' | 'hangar' | 'building' | 'house';
  /** Centre of its footprint. */
  x: number;
  z: number;
  /** Across (local x) and along (local z), before turning by heading. */
  width: number;
  length: number;
  /** Height of its top: for a pitched roof, of its eaves. */
  top: number;
  /** A roof that is not flat: the height of its ridge, which runs along the length. */
  ridge?: number;
  /** The shape of a roof with a ridge (roofs.ts); absent: two slopes, down to the eaves on both sides. */
  roof?: RoofShape;
  /** Height of its underside; default -1, buried in the ground. Above the ground: a bridge. */
  bottom?: number;
  /** Height of the ground it stands on, default 0: set by withTerrain, for the renderer. */
  ground?: number;
  /** Turned about the vertical axis, rad: positive turns its length from +z towards +x. */
  heading?: number;
  /**
   * Tilted about its own across axis (local x), rad: positive raises the +z end of its length.
   * A ramp, a tunnel's sloping piece. With pitch or roll the box turns about its middle (halfway
   * between bottom and top), its top is flat (no ridge), and only the physics knows it so far.
   */
  pitch?: number;
  /** Tilted about its own length (local z), after pitch, rad: positive moves its top towards +x, as a gate's roll. */
  roll?: number;
  /** What of the box is solid, when not all of it: a round post, a wing (solidShape.ts). Only the physics knows it. */
  shape?: SolidShape;
  /** What its top is made of. */
  surface: SurfaceKind;
  /** Hangars: their doors (hangars.ts). Only drawn. */
  doors?: readonly Door[];
  /** The paints of its walls and roof, where they are known (hangars.ts). Only drawn. */
  walls?: WallPaint;
  cover?: RoofPaint;
  /** Another part of the building before it in the list: its colours, and taken away with it. */
  joined?: boolean;
  /** Runways: designations and displaced thresholds for procedural markings. */
  runway?: RunwayOverlayMeta;
  /**
   * A building the scenery took away (buildings.ts, takeAway): neither drawn nor solid. It stays
   * in the list, so that the others keep their colours and the world's own do not come in its place.
   */
  removed?: boolean;
}

/** A place on Earth: degrees, and metres above sea level. */
export interface GeoPoint { lat: number; lon: number; elevation: number }

/**
 * An aerial photo laid on the ground: a square of side 2 x half metres, north up, centred
 * on the origin or on centre [x, z], in a file under the web app's public folder (made by
 * geodata: pnpm places build).
 */
export interface GroundImage { file: string; half: number; pixels: number; centre?: [number, number] }

/**
 * Where the ground is water: square cells of side cell metres over the square of side
 * 2 x reach on the origin, in rows from the south; each row lists runs of wet columns as
 * [from, to) pairs. Made by geodata (pnpm places build). outlines: the shapes the cells were filled
 * from, for a sharp shore where it is drawn; each a ring x, z, x, z... (m), islands the other way round.
 */
export interface WaterGrid { cell: number; reach: number; rows: number[][]; outlines?: number[][] }

/** A named reference spot on an airfield (runway threshold, RC strip, apron, pad, roof). */
export interface MapAnchor {
  /** World x, y, z (m). */
  position: Vec3;
  /** Direction the anchor faces, rad: 0 is +z (north), positive turns towards +x. */
  heading: number;
  /** Optional RC pilot eye position for Ground view when using this anchor. */
  pilot?: Vec3;
  /** Starting here is starting in the air. */
  spawn?: SpawnOptions;
}

export interface FieldMap {
  /** Authored scenery, drawn from its models and road ribbons. */
  objects?: MapObjects;
  id: string;
  /** Where the map's origin is on Earth, for real places: x east, z north, y up from there. */
  origin?: GeoPoint;
  /**
   * Half the side of the flying area in metres, a square: centred on the origin, or for the
   * ground view on centre ([x, z]), as a big airport's pilot may stand far from it. From the
   * ground view (standing beside the field, the aircraft must stay in sight; the least, it
   * grows with the wingspan: flyingArea) and from the views that follow the aircraft (the
   * scenery's edge).
   */
  perimeter: { ground: number; following: number; centre?: [number, number] };
  /** Where aircraft start: x and z, on the highest surface there (y is ignored). */
  start: Vec3;
  /** Which way they face at the start, rad: 0 is +z (north), positive turns towards +x. */
  startHeading: number;
  /** The RC pilot's eyes, for the ground view. */
  pilot: Vec3;
  /**
   * Where each kind of aircraft starts instead of start, with its RC pilot (none for full-size
   * aircraft): drones among houses and trees, a full-size airplane on the runway's threshold.
   * A kind left out starts at start.
   */
  spots?: Partial<Record<SpotKind, MapAnchor>>;
  /** Named spots on the airfield used by training lessons, races and missions. */
  anchors?: Record<string, MapAnchor>;
  /** Hills begin this far from the centre (in the square's own measure), rise over ramp. */
  hills: { from: number; ramp: number; height: number };
  /** Mounds and hollows in the flat ground (not on real terrain). */
  bumps?: readonly Bump[];
  trees: Tree[];
  structures: Structure[];
  /** Trees beyond the list above: a tree file (treeFile.ts), under the web app's public folder. */
  treeFile?: string;
  /** Buildings beyond the structures above: rows (buildings.ts) as JSON, under the web app's public folder. */
  buildingsFile?: string;
  /** Aerial photos of the ground, widest first; each sharper one is drawn over the last. */
  imagery?: GroundImage[];
  /** Manifest-listed tiles, keyed by relative path. Only try files this place actually bundles. */
  bundledTiles?: ReadonlyMap<string, string>;
  /** Who the photos are from, as they ask to be credited (a name: not translated). */
  imageryCredit?: string;
  water?: WaterGrid;
  /** Streets to draw on the ground (streetFile.ts), from OpenStreetMap; tunnels are left out. */
  streets?: readonly Street[];
  /**
   * Where the terrain is detailed (geodata's build-place makes terrainFile from them):
   * airports, and whatever else is worth flying to.
   */
  pois?: Poi[];
  /** Real ground heights (core terrain.ts), under the web app's public folder. */
  terrainFile?: string;
  /** Who the heights are from, as they ask to be credited (a name: not translated). */
  terrainCredit?: string;
  /** The mountains in sight beyond all of it (farMountains.ts) and their photo, under the web app's public folder; absent: none. */
  mountains?: { file: string; photo: string };
  /** The tall buildings of a city in sight (place.ts), under the web app's public folder; absent: none. */
  skyline?: string;
  /** The terrain file once loaded (withTerrain): the ground's heights, in place of hills. */
  terrain?: Terrain;
  /**
   * Beyond the terrain, for real places (withTerrain): the world's tiles the renderer shows
   * (worldTiles.ts). Where none is shown, the terrain's edge carries on.
   */
  world?: WorldGround;
  /**
   * Half the side of the square around the origin whose world terrain tiles are baked
   * (geodata: pnpm world-terrain), m: the views following the aircraft may fly that far.
   */
  worldReach?: number;
  /** The hour, by the sun, that it is always here; absent: noon. */
  sunHour?: number;
  /** The city this place belongs to, x and z in m: flown over too, however far from the airport (cityModels.ts). */
  cityArea?: Area;
  /** Zones where streamed world terrain and imagery split past z13 (terrain through z15, photos through z19). */
  detailZones?: DetailZone[];
  /** The same as polygons, and as painted tiles (worldTiles.ts DetailAreas). */
  detailPolygons?: DetailPolygon[];
  detailTiles?: DetailTile[];
  /** Official airport metadata (windsocks, magnetic variation, frequencies, navaids). */
  airportMeta?: AirportMeta;
}

/**
 * A place that matters, x and z on the map, radius in metres: the terrain is sharpest within
 * it. An airport's ground is levelled to flatten (m) over the radius, blending into the land
 * around over blend metres; other places (a canyon, a mountain) keep their shape.
 */
export interface Poi { name: string; x: number; z: number; radius: number; flatten?: number; blend?: number }

/** A round mound, or a hollow (height below 0): height m at x, z, level with the ground radius m out. */
export interface Bump { x: number; z: number; radius: number; height: number }

/** How far the bumps raise the ground at x, z, m. */
function bumpAt(bumps: readonly Bump[], x: number, z: number): number {
  let h = 0;
  for (const b of bumps) {
    const dx = x - b.x, dz = z - b.z;
    // Out of reach along x or z is out of reach: most bumps are ruled out without Math.hypot, which
    // V8 doesn't inline and whose answer it boxes (pnpm alloc). The same heights, to the last digit.
    if (Math.abs(dx) >= b.radius || Math.abs(dz) >= b.radius) continue;
    const d = Math.hypot(dx, dz);
    if (d < b.radius) h += b.height * (1 + Math.cos(Math.PI * d / b.radius)) / 2;
  }
  return h;
}

/** Repeatable random numbers in 0..1 (mulberry32): the same seed gives the same map. */
export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Distance from the centre as the square measures it: equal along each side. */
const squareDistance = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z));

/** Smoothly levels heights inside any POI with a flatten target (m above origin). */
export function applyPoiFlatten(pois: readonly Poi[] | undefined, x: number, z: number, height: number): number {
  if (!pois?.length) return height;
  let h = height;
  for (const p of pois) {
    if (p.flatten === undefined) continue;
    const blend = p.blend ?? 300, dx = x - p.x, dz = z - p.z;
    // Twice the reach away along x or z is well past it, where t is exactly 1: no Math.hypot there
    // (V8 boxes its answer), and the same heights to the last digit.
    const far = blend > 0 && Math.max(Math.abs(dx), Math.abs(dz)) >= 2 * (p.radius + blend) && p.radius >= 0;
    const t = far ? 1 : Math.min(1, Math.max(0, (Math.hypot(dx, dz) - p.radius) / blend));
    const keep = t * t * (3 - 2 * t);
    h = p.flatten + (h - p.flatten) * keep;
  }
  return h;
}

/** What heightUnder found, m. */
export const under = new Float64Array(1);
const asked = new Float64Array(3);

/** Ground height in metres: the terrain's, the world tiles' (for real places without a terrain file), or hills. */
export function heightAt(map: FieldMap, x: number, z: number) {
  asked[0] = x;
  asked[2] = z;
  heightUnder(map, asked);
  return under[0];
}

/**
 * heightAt under a point, left in `under`, for what asks many times a flight step: V8 makes an object, 16 bytes, of each
 * fraction passed to a call that it does not inline, and of the one returned (pnpm alloc).
 */
export function heightUnder(map: FieldMap, p: ArrayLike<number>): void {
  const x = p[0], z = p[2];
  if (map.terrain) {
    const world = onWorld(map, x, z) ? map.world!.heightAt(x, z) : undefined;
    under[0] = world ?? terrainHeight(map.terrain, x, z);
    return;
  }
  if (map.world) {
    const world = map.world.heightAt(x, z);
    if (world !== undefined) { under[0] = applyPoiFlatten(map.pois, x, z, world); return; }
  }
  const bump = map.bumps ? bumpAt(map.bumps, x, z) : 0;
  const { from, ramp, height } = map.hills;
  const t = Math.min(1, Math.max(0, (squareDistance(x, z) - from) / ramp));
  if (t === 0) { under[0] = bump; return; }
  const rise = t * t * (3 - 2 * t); // smoothstep
  // Rolling hills from a few long waves, 0..1.
  const waves = (Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.009) + Math.sin((x + z) * 0.006) * 0.6 + 1.6) / 3.2;
  under[0] = height * rise * waves + bump;
}

/** Whether x, z is beyond the map's terrain (or has no local terrain file), where the world's tiles are the ground. */
const onWorld = (map: FieldMap, x: number, z: number) =>
  map.world !== undefined && (map.terrain === undefined || squareDistance(x, z) >= terrainReach(map.terrain));

/**
 * How deep the water at x, z is, m (0: dry), where the ground is this high: by the map's own grid, beyond it by
 * the world's tiles of water, and where none is loaded the world's ground at the sea's height is sea.
 */
export function waterDepth(map: FieldMap, x: number, z: number, height: number): number {
  const { water, world } = map, own = water !== undefined && squareDistance(x, z) < water.reach;
  if (own && waterAt(water, x, z)) return waterDepthAt(water, x, z);
  const known = own ? undefined : world?.waterDepthAt(x, z);
  return known ?? (onWorld(map, x, z) && world!.isSea(height) ? MAX_WATER_DEPTH : 0);
}

/**
 * The map on this terrain: its heights, and each structure standing on the ground under its
 * middle (its heights were above 0), sunk to below the lowest corner. RC pilots stand on it.
 */
export function withTerrain(map: FieldMap, terrain: Terrain): FieldMap {
  const structures = map.structures.map((s): Structure => {
    const ground = terrainHeight(terrain, s.x, s.z);
    const cos = Math.cos(s.heading ?? 0), sin = Math.sin(s.heading ?? 0);
    let low = ground;
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = lx * s.width / 2, z = lz * s.length / 2; // a corner, in the structure's own axes
      low = Math.min(low, terrainHeight(terrain, s.x + x * cos + z * sin, s.z - x * sin + z * cos));
    }
    return {
      ...s,
      ground,
      top: s.top + ground,
      ridge: s.ridge === undefined ? undefined : s.ridge + ground,
      bottom: s.bottom === undefined ? low - 1 : s.bottom + ground,
    };
  });
  // An RC pilot stands on it too, not at the height of the map's origin.
  const stands = ([x, , z]: Vec3): Vec3 => [x, terrainHeight(terrain, x, z) + PILOT_EYES, z];
  const standing = <T extends object>(places: T): T =>
    Object.fromEntries(Object.entries(places).map(([id, p]: [string, MapAnchor]) => [id, p.pilot ? { ...p, pilot: stands(p.pilot) } : p])) as T;
  return {
    ...map, terrain, structures, pilot: stands(map.pilot),
    ...(map.spots && { spots: standing(map.spots) }), ...(map.anchors && { anchors: standing(map.anchors) }),
    world: map.origin && new WorldGround(map.origin),
  };
}

/** Whether the ground at x, z is water. */
export function waterAt(grid: WaterGrid, x: number, z: number) {
  const row = grid.rows[Math.floor((z + grid.reach) / grid.cell)];
  if (!row) return false;
  const i = Math.floor((x + grid.reach) / grid.cell);
  for (let k = 0; k < row.length && row[k] <= i; k += 2) if (i < row[k + 1]) return true;
  return false;
}

/**
 * The stretches of water in lines along x, count of them from z0 up, step apart: span(line, from, to), m.
 * Water is where the rings go round a place at all, so shapes may overlap.
 */
export function outlineSpans(outlines: readonly ArrayLike<number>[], z0: number, step: number, count: number, span: (line: number, from: number, to: number) => void) {
  const edges = (each: (line: number, x: number, turn: number) => void) => {
    for (const ring of outlines) for (let b = 0, a = ring.length - 2; b < ring.length; a = b, b += 2) {
      const za = ring[a + 1], zb = ring[b + 1], up = zb > za, low = up ? za : zb, high = up ? zb : za;
      const end = Math.min(count, Math.ceil((high - z0) / step));
      for (let i = Math.max(0, Math.ceil((low - z0) / step)); i < end; i++) {
        each(i, ring[a] + (z0 + i * step - za) * (ring[b] - ring[a]) / (zb - za), up ? 1 : -1);
      }
    }
  };
  const first = new Uint32Array(count + 1);
  edges((i) => { first[i + 1]++; });
  for (let i = 0; i < count; i++) first[i + 1] += first[i];
  const xs = new Float64Array(first[count]), turns = new Int8Array(first[count]), filled = first.slice();
  edges((i, x, turn) => {
    let k = filled[i]++;
    for (; k > first[i] && xs[k - 1] > x; k--) { xs[k] = xs[k - 1]; turns[k] = turns[k - 1]; }
    xs[k] = x; turns[k] = turn;
  });
  for (let i = 0; i < count; i++) {
    let round = 0, from = 0;
    for (let k = first[i]; k < first[i + 1]; k++) {
      if (!round) from = xs[k];
      round += turns[k];
      if (!round) span(i, from, xs[k]);
    }
  }
}

/** Synthetic seabed depth bounds (m) and beach slope (m depth per m offshore) from WaterGrid. */
export const MIN_WATER_DEPTH = 0.15;
export const MAX_WATER_DEPTH = 3;
export const BEACH_SLOPE = 0.08;
const shoreDistances = new WeakMap<WaterGrid, Uint8Array>();

/**
 * 2-pass Manhattan distance (in grid cells, capped at 255) from each wet cell to the nearest
 * dry cell. Grid borders are not treated as shorelines so open sea stays at MAX_WATER_DEPTH.
 */
function shoreDistanceGrid(grid: WaterGrid): Uint8Array {
  const cached = shoreDistances.get(grid);
  if (cached) return cached;
  const n = grid.rows.length;
  const dist = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    const row = grid.rows[j], base = j * n;
    for (let k = 0; k + 1 < row.length; k += 2) {
      const i0 = Math.max(0, row[k]), i1 = Math.min(n, row[k + 1]);
      for (let i = i0; i < i1; i++) dist[base + i] = 255;
    }
  }
  // Forward pass (south-west to north-east)
  for (let j = 0; j < n; j++) {
    const base = j * n;
    for (let i = 0; i < n; i++) {
      let d = dist[base + i];
      if (!d) continue;
      if (i > 0 && dist[base + i - 1] + 1 < d) d = dist[base + i - 1] + 1;
      if (j > 0 && dist[base - n + i] + 1 < d) d = dist[base - n + i] + 1;
      dist[base + i] = d;
    }
  }
  // Backward pass (north-east to south-west)
  for (let j = n - 1; j >= 0; j--) {
    const base = j * n;
    for (let i = n - 1; i >= 0; i--) {
      let d = dist[base + i];
      if (!d) continue;
      if (i + 1 < n && dist[base + i + 1] + 1 < d) d = dist[base + i + 1] + 1;
      if (j + 1 < n && dist[base + n + i] + 1 < d) d = dist[base + n + i] + 1;
      dist[base + i] = d;
    }
  }
  shoreDistances.set(grid, dist);
  return dist;
}

/**
 * Estimated water depth at x, z (m): 0 on dry land, shallow near a beach (MIN_WATER_DEPTH to
 * ~0.4 m at 5 m offshore), deepening with distance from shore up to MAX_WATER_DEPTH.
 */
export function waterDepthAt(grid: WaterGrid, x: number, z: number): number {
  const n = grid.rows.length;
  const j = Math.floor((z + grid.reach) / grid.cell);
  const i = Math.floor((x + grid.reach) / grid.cell);
  if (j < 0 || j >= n || i < 0 || i >= n) return 0;
  const cells = shoreDistanceGrid(grid)[j * n + i];
  if (cells === 0) return 0;
  if (cells >= 255) return MAX_WATER_DEPTH;
  return Math.max(MIN_WATER_DEPTH, Math.min(MAX_WATER_DEPTH, cells * grid.cell * BEACH_SLOPE));
}

/** From the ground view, a pilot keeps an aircraft in sight to about this many wingspans away. */
export const SIGHT_SPANS = 700;

/** A rectangle of the ground, its sides along x and z, m. */
export interface Area { x0: number; x1: number; z0: number; z1: number }
const around = (x: number, z: number, half: number): Area => ({ x0: x - half, x1: x + half, z0: z - half, z1: z + half });
/** The smallest rectangle with both in it. */
export const areaOfBoth = (a: Area, b: Area | undefined): Area =>
  (b ? { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1) } : a);
export const insideArea = (a: Area, x: number, z: number) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1;

/**
 * The flying area. Following the aircraft: up to the scenery's edge, or as far as the world's
 * terrain is baked, and the place's city; a start near its edge has room behind it too.
 * Standing (the ground view): as far as an aircraft of this wingspan (m) stays in sight, at
 * least perimeter.ground and never past the scenery's edge; round the start when that is far from the pilot's place.
 */
export function flyingArea(map: FieldMap, standing = false, span = 0, start?: Vec3): Area {
  if (standing) {
    const half = Math.min(map.perimeter.following, Math.max(map.perimeter.ground, SIGHT_SPANS * span)), [x, z] = map.perimeter.centre ?? [0, 0];
    return start && squareDistance(start[0] - x, start[2] - z) > half / 2 ? around(start[0], start[2], half) : around(x, z, half);
  }
  const half = Math.max(map.perimeter.following, map.worldReach ?? 0), all = areaOfBoth(around(0, 0, half), map.cityArea);
  return start ? areaOfBoth(all, around(start[0], start[2], half / 2)) : all;
}

/** Inside the flying area; standing: as seen from the ground view (see flyingArea). */
export const insideField = (map: FieldMap, x: number, z: number, standing = false, span = 0) =>
  insideArea(flyingArea(map, standing, span), x, z);

/** The flying areas every map has for now: 3 km square from the ground, 5 km following. */
export const PERIMETER = { ground: 1500, following: 2500 };
/** Hills beyond the flying area: begin just past it, rise over 1.5 km. */
export const HILLS = { from: PERIMETER.following + 150, ramp: 1500, height: 120 };

/** Metres east (x) and north (z) of origin, for a place nearby (a few km: flat Earth). */
export function geoToLocal(origin: GeoPoint, lat: number, lon: number): [number, number] {
  const phi = origin.lat * Math.PI / 180;
  // Metres per degree on the WGS84 ellipsoid at this latitude.
  const perLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const perLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
  return [(lon - origin.lon) * perLon, (lat - origin.lat) * perLat];
}

/** The reverse of geoToLocal: [lat, lon] of the point x metres east and z north of origin. */
export function localToGeo(origin: GeoPoint, x: number, z: number): [number, number] {
  const [east, north] = geoToLocal(origin, origin.lat + 1, origin.lon + 1); // metres per degree
  return [origin.lat + z / north, origin.lon + x / east];
}

/** How far left of and behind an RC aircraft its pilot stands at the start, m each: just under 4 m away. Nearer, they look so steeply down that the horizon is out of sight. */
const BESIDE = 2.8;
/** How high an RC pilot's eyes are, m. */
export const PILOT_EYES = 1.7;
/** Where an RC pilot's eyes are for an aircraft starting here (Frank, 2026-12-25: 2 to 4 m from it, on every map). */
export function pilotBeside([x, y, z]: Vec3, heading: number): Vec3 {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  return [x - BESIDE * (sin + cos), y + PILOT_EYES, z - BESIDE * (cos - sin)];
}

/** pilotBeside on uneven ground, or among houses: standing on the ground, on the first side where it is about as high as at the aircraft (no roof, no pit). */
export function pilotOnGround(at: Vec3, heading: number, groundAt: (x: number, z: number) => number): Vec3 {
  const sides = [0, 2, -2, 4, 1, -1, 3, -3].map((k): Vec3 => {
    const [x, , z] = pilotBeside(at, heading + k * Math.PI / 4);
    return [x, groundAt(x, z) + PILOT_EYES, z];
  });
  return sides.find((p) => Math.abs(p[1] - PILOT_EYES - at[1]) < 1) ?? sides[0];
}

/** A named anchor on the map, falling back to the map's default start spot. */
export function mapAnchor(map: FieldMap, name?: string): MapAnchor {
  if (name && map.anchors?.[name]) return map.anchors[name];
  return { position: map.start, heading: map.startHeading, pilot: map.pilot };
}

/**
 * Converts an anchor-local offset [right, agl, forward] (m) to world coordinates.
 * When `groundAt` is supplied, `y` is measured above the surface at (x, z); otherwise above anchor.position[1].
 */
export function anchorToWorld(
  anchor: MapAnchor,
  offset: Vec3 = [0, 0, 0],
  groundAt?: (x: number, z: number) => number,
): Vec3 {
  const cos = Math.cos(anchor.heading);
  const sin = Math.sin(anchor.heading);
  const x = anchor.position[0] + offset[0] * cos + offset[2] * sin;
  const z = anchor.position[2] - offset[0] * sin + offset[2] * cos;
  const baseY = groundAt ? groundAt(x, z) : anchor.position[1];
  return [x, baseY + offset[1], z];
}

/** A rectangle kept free of trees, turned by heading like a structure. */
export interface Clearing { x: number; z: number; halfX: number; halfZ: number; heading?: number }

function inClearing(c: Clearing, x: number, z: number) {
  const dx = x - c.x, dz = z - c.z;
  const cos = Math.cos(c.heading ?? 0), sin = Math.sin(c.heading ?? 0);
  return Math.abs(dx * cos - dz * sin) < c.halfX && Math.abs(dx * sin + dz * cos) < c.halfZ;
}

/**
 * Trees in clumps and alone up to reach (square measure) from the centre, never in a
 * clearing. Clumps as dense as on the first 1.4 km test field, wherever the reach.
 */
export function scatterTrees(seed: number, reach: number, clear: readonly Clearing[]): Tree[] {
  const rand = random(seed);
  const trees: Tree[] = [];
  const area = (reach / 700) ** 2;
  const add = (x: number, z: number) => {
    if (squareDistance(x, z) > reach || clear.some((c) => inClearing(c, x, z))) return;
    trees.push({ x, z, height: 5 + rand() * 7 });
  };
  for (let c = 0; c < Math.round(14 * area); c++) {
    const cx = (rand() * 2 - 1) * reach;
    const cz = (rand() * 2 - 1) * reach;
    for (let i = 0; i < 18; i++) {
      const angle = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 45;
      add(cx + Math.cos(angle) * r, cz + Math.sin(angle) * r);
    }
  }
  for (let i = 0; i < Math.round(80 * area); i++) add((rand() * 2 - 1) * reach, (rand() * 2 - 1) * reach);
  return trees;
}
