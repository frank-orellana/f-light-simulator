// Places built by geodata (pnpm places build): a place.json manifest (PLACE_SCHEMA) and
// its files, turned into a FieldMap. The types mirror geodata/src/place/manifest.ts,
// which docs/POI_MANIFEST.md there describes: metres and degrees, in a map's local frame (x
// east, z north, y up from the origin; headings from true north, clockwise).
import { SPOT_KINDS, type SpotKind } from './aircraft.ts';
import { fromRows, type BuildingRow } from './buildings.ts';
import { cityArea } from './cityModels.ts';
import {
  geoToLocal, HILLS, PERIMETER, pilotBeside, type AirportFrequency, type AirportMeta, type AirportNavaid,
  type FieldMap, type GeoPoint, type GroundImage, type Poi, type RunwayMarkingKind, type Structure,
  type SurfaceKind, type VgsiSpec, type WaterGrid,
} from './map.ts';
import type { MOUNTAIN_FORMAT } from './farMountains.ts';
import type { Vec3 } from './math.ts';
import type { Street, STREET_FILE_FORMAT } from './streetFile.ts';
import type { TREE_FILE_FORMAT } from './treeFile.ts';
import { WorldGround, type DetailPolygon, type DetailTile, type DetailZone } from './worldTiles.ts';

export const PLACE_SCHEMA = 6;
export const INDEX_SCHEMA = 2;

/**
 * The builds a place can be bundled in (DECISIONS.md, Maps and content, "Places bundled per
 * build"): the web game, the Android and iOS apps, the Electron download, Steam and the Quest.
 */
export const BUILD_TARGETS = ['web', 'android', 'ios', 'desktop', 'steam', 'quest'] as const;
export type BuildTarget = typeof BUILD_TARGETS[number];

/**
 * A place's detail tier (docs/todo/geodata.md, POI detail tiers): how sharp its world tiles
 * stream. Hero the sharpest, high the default, medium and low lighter on bandwidth.
 */
export type PlaceTier = 'hero' | 'high' | 'medium' | 'low';
export const PLACE_TIERS: readonly PlaceTier[] = ['hero', 'high', 'medium', 'low'];
/** The finest world tile zoom a place of each tier streams in its detail areas (hero is held at MAX_DETAIL_ZOOM for now). */
export const TIER_MAX_ZOOM: Record<PlaceTier, number> = { hero: 19, high: 18, medium: 14, low: 13 };

export interface PlaceSpot { start: Vec3; startHeading_deg: number; pilot?: Vec3 }

export interface PlaceManifest {
  schema: number;
  id: string;
  slug: string;
  name: string;
  kind: 'airport' | 'landmark' | 'area';
  /** Absent: high. */
  tier?: PlaceTier;
  version: number;
  built: string;
  builder: string;
  origin: { lat: number; lon: number; elevation_m: number; src?: { elevation_ft?: number } };
  bounds: { half_m: number; south: number; west: number; north: number; east: number };
  airport?: {
    icao: string | null;
    faaSiteNo: string;
    faaCycle: string;
    patternAltitude_m: number | null;
    src?: { patternAltitude_ft?: number | null };
    magVar_deg?: number | null;
    towerType?: string | null;
    ctaf?: string | null;
    windsock?: boolean | null;
    segmentedCircle?: boolean | null;
    beacon?: string | null;
    frequencies?: AirportFrequency[];
    navaids?: Omit<AirportNavaid, 'x' | 'z'>[];
    runways: PlaceRunway[];
  };
  /**
   * Where each kind of aircraft starts, all five resolved by the builder: x and z (y is ignored),
   * heading, and the RC pilot's eyes (RC kinds and drones only). The RC airplane's is the map's start.
   */
  spots: Record<SpotKind, PlaceSpot>;
  flatten: Poi[];
  /** The ground view's flying area: a square around x, z. Absent: PERIMETER.ground around the pilot. */
  flyingArea?: { x: number; z: number; half_m: number };
  /** The hour, by the sun, that it is always there; absent: noon. */
  sunHour?: number;
  imagery?: {
    rings: { name: string; file: string; half_m: number; pixels: number; centre?: [number, number]; sourceId: string }[];
    tileJob: string | null;
  };
  terrain?: { file: string; format: 'FLTR'; sourceId: string };
  /** The mountains in sight beyond the drawn ground (farMountains.ts) and their one photo; absent: none. */
  mountains?: { file: string; format: typeof MOUNTAIN_FORMAT; sourceId: string; photo: string; photoSourceId: string };
  /** The tall buildings of a city in sight, a pack (tilePacks.ts) of city tiles, gzipped, for before its streamed tiles are there, or without a connection; absent: none. */
  skyline?: { file: string; format: 'FLWP'; sourceId: string };
  features?: {
    trees?: PlaceFeatureFile & { format: typeof TREE_FILE_FORMAT };
    buildings?: PlaceFeatureFile;
    water?: PlaceFeatureFile;
    streets?: PlaceFeatureFile & { format: typeof STREET_FILE_FORMAT };
  };
  landmarks: {
    id: string; name: string; kind: string | null; lat: number; lon: number; x: number; z: number;
    size_m: number | null; sourceId: string | null;
  }[];
  worldReach_m: number;
  detailZones?: { name?: string; x: number; z: number; radius_m: number; maxZoom: number }[];
  /** Detail areas as polygons, corners [x, z] in m, and as painted Web Mercator tiles. */
  detailPolygons?: { name?: string; points: [number, number][]; maxZoom: number }[];
  detailTiles?: { z: number; x: number; y: number }[];
  sources: {
    id: string; licence: string; credit: string | null; commercialRedistribution: string | null;
    attributionRequired: string | null; termsUrl: string | null; vintage: string | null;
  }[];
  release: { shippable: boolean; reasons: string[] };
  /** The builds whose package includes this place; empty: online only (downloaded when flown). */
  bundleIn: BuildTarget[];
  files: { path: string; bytes: number; sha256: string }[];
}

export interface PlaceRunway {
  id: string;
  length_m: number | null;
  width_m: number | null;
  surface: string | null;
  edgeLights?: string | null;
  src: { length_ft: number | null; width_ft: number | null };
  ends: {
    id: string; trueHeading_deg: number | null; lat: number | null; lon: number | null;
    elevation_m: number | null; displacedThreshold_m: number | null;
    marking?: string | null;
    vgsi?: string | null;
    glideAngle_deg?: number | null;
    approachLights?: string | null;
    reil?: boolean | null;
    ils?: string | null;
    rightTraffic?: boolean | null;
    src: { elevation_ft: number | null; displacedThreshold_ft: number | null };
  }[];
}

export interface PlaceFeatureFile { file: string; sourceId: string }

/** A single built place in places/index.json. */
export interface PlaceIndexEntry {
  id: string;
  slug: string;
  name: string;
  kind: PlaceManifest['kind'];
  lat: number;
  lon: number;
  version: number;
  path: string;
  bytes: number;
  shippable: boolean;
  /** As in its place.json. */
  bundleIn: BuildTarget[];
  /** Its picture in the list of maps, beside the index: previews/kbos-1f0c9a2e.webp, named by its contents. Not a file of the
   *  place: a new one changes neither its version nor its download. */
  preview?: string;
  /** Of a map in drafts.json: the set of the distant scenery it needs, which the list of the released maps does not name. */
  tiles?: string;
}

/** places/index.json, and drafts.json beside it: the maps that are not released, which only test builds read. */
export interface PlaceIndex {
  schema: number;
  generated: string;
  /** The newest set of the distant scenery (packs/9; which set each pack is in: packs/9.json, packList.ts); absent: the folder tiles, each tile a file. */
  tiles?: string;
  places: PlaceIndexEntry[];
}

/** The files a place's FieldMap needs read before it is made: buildings and water are solid, streets are drawn. */
export interface PlaceData { buildings?: readonly BuildingRow[]; water?: WaterGrid; streets?: readonly Street[] }

const DEG = Math.PI / 180;

/** What wheels roll on, from FAA or OurAirports surface codes. */
function surfaceOf(code: string | null): SurfaceKind {
  const c = (code ?? '').toUpperCase();
  if (c.startsWith('CON')) return 'concrete';
  if (c.startsWith('TURF') || c.startsWith('GRAS') || c.startsWith('GRS') || c.startsWith('DIRT') || c.startsWith('GRVL')) return 'grass';
  return 'asphalt';
}

/** Maps FAA RWY_MARKING_TYPE_CODE to our rendering class. */
export function parseRunwayMarking(code?: string | null): RunwayMarkingKind | undefined {
  const c = (code ?? '').trim().toUpperCase();
  if (!c || c === 'NONE') return undefined;
  if (c === 'PIR') return 'precision';
  if (c === 'NPI') return 'nonprecision';
  if (c === 'BSC' || c === 'BUOY' || c === 'STOL' || c === 'TRF' || c === 'NSTD') return 'basic';
  return undefined;
}

/** Parses FAA VGSI_CODE (e.g. 'P4L', 'P2R', 'V4L', 'PSIL') into a structured PAPI/VASI spec. */
export function parseVgsi(code?: string | null, angleDeg?: number | null): VgsiSpec | undefined {
  const c = (code ?? '').trim().toUpperCase();
  if (!c || c === 'N' || c === 'NONE') return undefined;
  const angle = angleDeg && angleDeg >= 1.5 && angleDeg <= 8 ? angleDeg : 3.0;
  const side: 'left' | 'right' = c.endsWith('R') ? 'right' : 'left';
  if (c.startsWith('P')) {
    const boxes: 2 | 4 = c.includes('2') ? 2 : 4;
    return { kind: 'papi', boxes, side, angle_deg: angle };
  }
  if (c.startsWith('V') || c.startsWith('S') || c.startsWith('T')) {
    const boxes: 2 | 4 = c.includes('4') || c.includes('6') || c.includes('12') || c.includes('16') ? 4 : 2;
    return { kind: 'vasi', boxes, side, angle_deg: angle };
  }
  return undefined;
}

/** Maps FAA RWY_LGT_CODE (HIGH/MED/LOW) to our edge lighting intensity. */
export function parseEdgeLights(code?: string | null): 'high' | 'medium' | 'low' | undefined {
  const c = (code ?? '').trim().toUpperCase();
  if (c === 'HIGH' || c === 'HIRL') return 'high';
  if (c === 'MED' || c === 'MIRL') return 'medium';
  if (c === 'LOW' || c === 'LIRL') return 'low';
  return undefined;
}

interface RunwayLike {
  id: string;
  width_m: number | null;
  surface: string | null;
  edgeLights?: string | null;
  ends: {
    id: string;
    lat: number | null;
    lon: number | null;
    displacedThreshold_m: number | null;
    marking?: string | null;
    vgsi?: string | null;
    glideAngle_deg?: number | null;
    approachLights?: string | null;
    reil?: boolean | null;
    ils?: string | null;
    rightTraffic?: boolean | null;
  }[];
}

/** Each runway with both ends located: a box from end to end, with procedural overlay metadata. */
function runwayStructuresFrom(
  origin: { lat: number; lon: number; elevation: number },
  runways: readonly RunwayLike[],
): Structure[] {
  const buildEnd = (e: RunwayLike['ends'][number]) => {
    const marking = parseRunwayMarking(e.marking);
    const vgsi = parseVgsi(e.vgsi, e.glideAngle_deg);
    return {
      id: e.id,
      displacedThreshold_m: e.displacedThreshold_m ?? 0,
      ...(marking ? { marking } : {}),
      ...(vgsi ? { vgsi } : {}),
      ...(e.approachLights ? { approachLights: e.approachLights } : {}),
      ...(e.reil ? { reil: true } : {}),
      ...(e.ils ? { ils: e.ils } : {}),
      ...(e.rightTraffic ? { rightTraffic: true } : {}),
    };
  };
  return runways.flatMap((r): Structure[] => {
    const [a, b] = r.id.split('/').map((id) => r.ends.find((e) => e.id === id));
    if (a?.lat == null || a.lon == null || b?.lat == null || b.lon == null) return [];
    const [ax, az] = geoToLocal(origin, a.lat, a.lon), [bx, bz] = geoToLocal(origin, b.lat, b.lon);
    const edgeLights = parseEdgeLights(r.edgeLights);
    return [{
      kind: 'runway', x: (ax + bx) / 2, z: (az + bz) / 2,
      width: r.width_m ?? 23, length: Math.hypot(bx - ax, bz - az),
      heading: Math.atan2(bx - ax, bz - az), top: 0.05, surface: surfaceOf(r.surface),
      runway: {
        id: r.id,
        ends: [buildEnd(a), buildEnd(b)],
        ...(edgeLights ? { edgeLights } : {}),
      },
    }];
  });
}

/** Picks a realistic windsock spot offset cleanly beside the longest runway, clear of all runways. */
function defaultWindsockPosition(runways: readonly Structure[]): { x: number; z: number } | undefined {
  const rwy = [...runways].filter((s) => s.kind === 'runway').sort((a, b) => b.length - a.length)[0];
  if (!rwy) return undefined;
  const h = rwy.heading ?? 0;
  const sin = Math.sin(h), cos = Math.cos(h);
  const acrossOffset = Math.max(45, rwy.width / 2 + 32);
  const alongOffset = -Math.min(180, rwy.length * 0.22);
  const clearOfAll = (x: number, z: number) => runways.every((s) => {
    if (s.kind !== 'runway') return true;
    const sh = s.heading ?? 0;
    const dx = x - s.x, dz = z - s.z;
    const al = dx * Math.sin(sh) + dz * Math.cos(sh);
    const ac = dx * Math.cos(sh) - dz * Math.sin(sh);
    return Math.abs(al) > s.length / 2 + 25 || Math.abs(ac) > s.width / 2 + 20;
  });
  for (const side of [-1, 1]) {
    const x = rwy.x + alongOffset * sin + side * acrossOffset * cos;
    const z = rwy.z + alongOffset * cos - side * acrossOffset * sin;
    if (clearOfAll(x, z)) return { x, z };
  }
  return {
    x: rwy.x + alongOffset * sin - acrossOffset * cos,
    z: rwy.z + alongOffset * cos + acrossOffset * sin,
  };
}

function buildAirportMeta(
  origin: { lat: number; lon: number; elevation: number },
  runways: readonly Structure[],
  info?: {
    magVar_deg?: number | null;
    towerType?: string | null;
    ctaf?: string | null;
    windsock?: boolean | null;
    segmentedCircle?: boolean | null;
    beacon?: string | null;
    frequencies?: AirportFrequency[];
    navaids?: Omit<AirportNavaid, 'x' | 'z'>[];
  },
): AirportMeta | undefined {
  const freqs: AirportFrequency[] = [...(info?.frequencies ?? [])];
  if (info?.ctaf) {
    const mhz = Number(info.ctaf);
    if (Number.isFinite(mhz) && mhz > 100 && !freqs.some((f) => Math.abs(f.mhz - mhz) < 0.005)) {
      freqs.unshift({ type: 'CTAF', mhz });
    }
  }
  const navaids: AirportNavaid[] | undefined = info?.navaids?.length
    ? info.navaids.map((n) => {
      const [x, z] = geoToLocal(origin, n.lat, n.lon);
      return { ...n, x, z };
    })
    : undefined;
  const sockPos = info?.windsock === false ? undefined : defaultWindsockPosition(runways);
  const meta: AirportMeta = {
    ...(info?.magVar_deg != null ? { magVar_deg: info.magVar_deg } : {}),
    ...(info?.towerType ? { towerType: info.towerType } : {}),
    ...(info?.beacon ? { beacon: info.beacon } : {}),
    ...(sockPos ? { windsock: { ...sockPos, ...(info?.segmentedCircle ? { segmentedCircle: true } : {}) } } : {}),
    ...(freqs.length ? { frequencies: freqs } : {}),
    ...(navaids ? { navaids } : {}),
  };
  return Object.keys(meta).length ? meta : undefined;
}

function runwayStructures(place: PlaceManifest): Structure[] {
  const origin = { lat: place.origin.lat, lon: place.origin.lon, elevation: place.origin.elevation_m };
  return runwayStructuresFrom(origin, place.airport?.runways ?? []);
}

/** The credits of the sources with these ids, as they ask to be credited. */
const credits = (place: PlaceManifest, ids: (string | undefined)[]) => {
  const out = place.sources.filter((s) => ids.includes(s.id)).map((s) => s.credit ?? s.id);
  return out.length ? out.join('; ') : undefined;
};

/**
 * A FieldMap from a built place: files under basePath (the place's folder as the web app serves
 * it, e.g. 'maps/plymouth'), buildings and water from data (read beforehand: placeDataFiles).
 * Taxiways and aprons are not in the manifest yet: only runways and buildings stand on it.
 */
export function fieldMapFromManifest(place: PlaceManifest, basePath: string, data: PlaceData = {}): FieldMap {
  if (place.schema !== PLACE_SCHEMA) throw new Error(`${place.id}: place schema ${place.schema}, expected ${PLACE_SCHEMA}`);
  const base = basePath.replace(/\/+$/, '');
  const at = (file: string) => (base ? `${base}/${file}` : file);
  const tiles = new Map<string, string>();
  for (const { path } of place.files) {
    if (/^tiles\/(imagery|terrain)\/\d+\/\d+\/\d+\.(jpg|bin)$/.test(path)) tiles.set(path, at(path));
  }
  const imagery: GroundImage[] | undefined = place.imagery?.rings.map((r) => ({
    file: at(r.file), half: r.half_m, pixels: r.pixels, ...(r.centre ? { centre: r.centre } : {}),
  }));
  const origin = { lat: place.origin.lat, lon: place.origin.lon, elevation: place.origin.elevation_m };
  const rwyStructs = runwayStructures(place);
  const airportMeta = buildAirportMeta(origin, rwyStructs, place.airport);
  const { detailZones, detailPolygons, detailTiles } = placeDetailAreas(place);
  const home = place.spots.rcAirplane;
  // The place's photos, trees and flying area are centred on its pilot; in the game they stand by the aircraft.
  const centre: Vec3 = home.pilot ?? home.start;
  return {
    id: place.slug,
    ...(tiles.size ? { bundledTiles: tiles, imageryCredit: credits(place, place.sources.map(s => s.id)) } : {}),
    origin,
    perimeter: {
      ...PERIMETER,
      ground: place.flyingArea?.half_m ?? PERIMETER.ground,
      centre: place.flyingArea ? [place.flyingArea.x, place.flyingArea.z] : [centre[0], centre[2]],
    },
    worldReach: place.worldReach_m,
    ...(place.sunHour !== undefined ? { sunHour: place.sunHour } : {}),
    ...inCity(origin),
    ...(detailZones ? { detailZones } : {}),
    ...(detailPolygons ? { detailPolygons } : {}),
    ...(detailTiles ? { detailTiles } : {}),
    start: home.start,
    startHeading: home.startHeading_deg * DEG,
    pilot: pilotBeside(home.start, home.startHeading_deg * DEG),
    spots: Object.fromEntries(SPOT_KINDS.map((k) => {
      const s = place.spots[k];
      return [k, { position: s.start, heading: s.startHeading_deg * DEG, ...(s.pilot ? { pilot: pilotBeside(s.start, s.startHeading_deg * DEG) } : {}) }];
    })),
    hills: HILLS,
    trees: [],
    ...(place.features?.trees ? { treeFile: at(place.features.trees.file) } : {}),
    ...(data.water ? { water: data.water } : {}),
    ...(data.streets ? { streets: data.streets } : {}),
    structures: [...rwyStructs, ...fromRows(data.buildings ?? [])],
    ...(imagery ? { imagery, imageryCredit: credits(place, [...place.imagery!.rings.map((r) => r.sourceId), place.mountains?.photoSourceId]) } : {}),
    pois: place.flatten,
    ...(place.terrain ? { terrainFile: at(place.terrain.file), terrainCredit: credits(place, [place.terrain.sourceId]) } : {}),
    ...(place.mountains ? { mountains: { file: at(place.mountains.file), photo: at(place.mountains.photo) } } : {}),
    ...(place.skyline ? { skyline: at(place.skyline.file) } : {}),
    ...(airportMeta ? { airportMeta } : {}),
  };
}

/**
 * A place's detail areas as FieldMap holds them, each held to its tier's TIER_MAX_ZOOM (a
 * painted tile to its own zoom too). Throws on an unknown tier, a polygon of fewer than three
 * corners or a painted tile that is not on the Web Mercator grid.
 */
export function placeDetailAreas(place: Pick<PlaceManifest, 'id' | 'tier' | 'detailZones' | 'detailPolygons' | 'detailTiles'>) {
  const tier = place.tier ?? 'high';
  if (!PLACE_TIERS.includes(tier)) throw new Error(`${place.id}: unknown tier '${tier}'`);
  const cap = (zoom: number) => Math.min(zoom, TIER_MAX_ZOOM[tier]);
  const named = (name?: string) => (name ? { name } : {});
  const detailZones: DetailZone[] | undefined = place.detailZones?.length
    ? place.detailZones.map((z) => ({ ...named(z.name), x: z.x, z: z.z, radius: z.radius_m, maxZoom: cap(z.maxZoom) }))
    : undefined;
  const detailPolygons: DetailPolygon[] | undefined = place.detailPolygons?.length
    ? place.detailPolygons.map((p, i) => {
      if (p.points.length < 3 || p.points.some((q) => q.length !== 2 || !q.every(Number.isFinite))) {
        throw new Error(`${place.id}: detail polygon ${p.name ?? i} needs three or more [x, z] corners`);
      }
      return { ...named(p.name), points: p.points.map(([x, z]) => [x, z] as [number, number]), maxZoom: cap(p.maxZoom) };
    })
    : undefined;
  const detailTiles: DetailTile[] | undefined = place.detailTiles?.length
    ? place.detailTiles.map((t) => {
      const n = 2 ** t.z;
      if (!Number.isInteger(t.z) || t.z < 0 || !Number.isInteger(t.x) || !Number.isInteger(t.y) || t.x < 0 || t.y < 0 || t.x >= n || t.y >= n) {
        throw new Error(`${place.id}: detail tile ${t.z}/${t.x}/${t.y} is not a tile`);
      }
      return { z: t.z, x: t.x, y: t.y, maxZoom: cap(t.z) };
    })
    : undefined;
  return { tier, detailZones, detailPolygons, detailTiles };
}

/** The files to read for fieldMapFromManifest's data, relative to the place's folder. */
export const placeDataFiles = (place: PlaceManifest) => ({
  buildings: place.features?.buildings?.file,
  water: place.features?.water?.file,
  streets: place.features?.streets?.file,
});

export interface BasicAirportRunwayEnd {
  id: string;
  lat: number | null;
  lon: number | null;
  displacedThreshold_m: number | null;
  marking?: string | null;
  vgsi?: string | null;
  glideAngle_deg?: number | null;
  approachLights?: string | null;
  reil?: boolean | null;
  ils?: string | null;
  rightTraffic?: boolean | null;
}

export interface BasicAirportRunway {
  id: string;
  length_m: number | null;
  width_m: number | null;
  surface: string | null;
  edgeLights?: string | null;
  ends: BasicAirportRunwayEnd[];
}

/** Minimal metadata for flying any worldwide airport without a pre-baked place.json package. */
export interface BasicAirportSpec {
  code: string;
  slug: string;
  name: string;
  city?: string;
  country?: string;
  lat: number;
  lon: number;
  elevation_m: number;
  magVar_deg?: number | null;
  towerType?: string | null;
  ctaf?: string | null;
  windsock?: boolean | null;
  segmentedCircle?: boolean | null;
  beacon?: string | null;
  frequencies?: AirportFrequency[];
  navaids?: Omit<AirportNavaid, 'x' | 'z'>[];
  runways: BasicAirportRunway[];
}

/** The city around a map's origin, as FieldMap has it. */
const inCity = (origin: GeoPoint) => { const area = cityArea(origin); return area ? { cityArea: area } : {}; };

/**
 * Builds an immediately flyable fallback FieldMap for any airport (OurAirports / FAA NASR)
 * with procedural runways and world-tile streaming hooks, when no built place.json exists.
 */
export function fieldMapFromAirport(airport: BasicAirportSpec): FieldMap {
  const origin = { lat: airport.lat, lon: airport.lon, elevation: airport.elevation_m };
  const built = runwayStructuresFrom(origin, airport.runways);
  const structures: Structure[] = built.length
    ? built
    : [{
      kind: 'runway', x: 0, z: 0, width: 23, length: 900, heading: 0, top: 0.05, surface: 'asphalt',
      runway: { id: '36/18', ends: [{ id: '36', displacedThreshold_m: 0 }, { id: '18', displacedThreshold_m: 0 }] },
    }];
  const longest = [...structures].sort((a, b) => b.length - a.length)[0];
  const heading = longest.heading ?? 0;
  const sin = Math.sin(heading), cos = Math.cos(heading);
  const startAlong = -Math.max(0, longest.length / 2 - Math.min(120, longest.length * 0.2));
  const start: Vec3 = [longest.x + startAlong * sin, 0, longest.z + startAlong * cos];
  const ends = structures.flatMap((s) => {
    const h = s.heading ?? 0;
    const sh = Math.sin(h) * (s.length / 2), ch = Math.cos(h) * (s.length / 2);
    return [[s.x - sh, s.z - ch], [s.x + sh, s.z + ch]];
  });
  const xs = ends.map((e) => e[0]), zs = ends.map((e) => e[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const radius = Math.max(...ends.map(([x, z]) => Math.hypot(x - cx, z - cz))) + 100;
  const pois: Poi[] = [{ name: airport.code, x: cx, z: cz, radius, flatten: 0, blend: 300 }];
  const airportMeta = buildAirportMeta(origin, structures, airport);
  const detailZones: DetailZone[] = [
    { name: airport.code, x: cx, z: cz, radius: Math.max(2500, radius + 1200), maxZoom: 14 },
  ];
  return {
    id: airport.slug,
    origin,
    perimeter: { ...PERIMETER, centre: [start[0], start[2]] },
    worldReach: 10000,
    ...inCity(origin),
    detailZones,
    start,
    startHeading: heading,
    pilot: pilotBeside(start, heading),
    hills: { from: 4000, ramp: 2000, height: 0 },
    trees: [],
    structures,
    pois,
    world: new WorldGround(origin),
    ...(airportMeta ? { airportMeta } : {}),
  };
}

/** Default client cache budget for downloaded online places (300 MB). */
export const PLACE_CACHE_BUDGET_BYTES = 300 * 1024 * 1024;

export interface MergeCatalogOptions {
  /** Allow remote places with shippable === false (dev / local geodata testing only). */
  allowUnshippable?: boolean;
}

/**
 * Merges bundled places with remote/online places by slug.
 * Remote entries override bundled entries when remote.version > bundled.version (enabling
 * over-the-air updates to bundled airports). Non-shippable remote entries are filtered out
 * unless allowUnshippable is true (local dev testing).
 */
export function mergePlaceCatalog<T extends PlaceIndexEntry>(
  bundled: readonly T[],
  remote: readonly T[],
  options: MergeCatalogOptions = {},
): T[] {
  const bySlug = new Map<string, T>();
  for (const entry of bundled) bySlug.set(entry.slug, entry);
  for (const entry of remote) {
    if (!entry.shippable && !options.allowUnshippable) continue;
    const existing = bySlug.get(entry.slug);
    if (!existing || entry.version > existing.version) {
      bySlug.set(entry.slug, entry);
    }
  }
  return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Each place with the picture of the first of these lists that has one of it: the list a place is taken from may have none. */
export function withPreviews<T extends PlaceIndexEntry & { previewUrl?: string }>(places: readonly T[], ...lists: readonly (readonly T[])[]): T[] {
  return places.map((place) => {
    const from = lists.flat().find((p) => p.slug === place.slug && p.previewUrl);
    return from ? { ...place, preview: from.preview, previewUrl: from.previewUrl } : place;
  });
}

export interface CachedPlaceMeta {
  slug: string;
  bytes: number;
  lastUsed: number;
  pinned?: boolean;
}

/**
 * Returns the slugs of cached online places to evict (oldest lastUsed first) so total cached
 * bytes stay within maxBytes. Pinned entries are never evicted.
 */
export function selectCacheEvictions(
  entries: readonly CachedPlaceMeta[],
  maxBytes = PLACE_CACHE_BUDGET_BYTES,
): string[] {
  let total = entries.reduce((sum, e) => sum + Math.max(0, e.bytes), 0);
  if (total <= maxBytes) return [];
  const evictable = entries.filter((e) => !e.pinned).sort((a, b) => a.lastUsed - b.lastUsed);
  const evict: string[] = [];
  for (const entry of evictable) {
    if (total <= maxBytes) break;
    evict.push(entry.slug);
    total -= Math.max(0, entry.bytes);
  }
  return evict;
}

export interface SearchablePlace {
  id: string;
  name: string;
  code?: string;
  description?: string;
}

/**
 * Filters and ranks maps/airports by ICAO/FAA code, slug, name, or description.
 * Empty query returns items unchanged.
 */
export function filterPlaces<T extends SearchablePlace>(items: readonly T[], rawQuery: string): T[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...items];
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    const code = (item.code ?? '').toLowerCase();
    const id = item.id.toLowerCase();
    const name = item.name.toLowerCase();
    const desc = (item.description ?? '').toLowerCase();
    const shortCode = code.length === 4 && code.startsWith('k') ? code.slice(1) : '';
    let score = 0;
    if (code === q || shortCode === q || id === q) score = 100;
    else if (code.startsWith(q) || shortCode.startsWith(q) || id.startsWith(q)) score = 80;
    else if (name.startsWith(q)) score = 70;
    else if (name.includes(q)) score = 50;
    else if (code.includes(q) || id.includes(q)) score = 40;
    else if (desc.includes(q)) score = 20;
    if (score > 0) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name)).map((s) => s.item);
}
