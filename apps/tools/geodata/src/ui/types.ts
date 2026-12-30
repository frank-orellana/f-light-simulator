// What the geodata server sends the UI (src/placesApi.ts, src/poi.ts, src/sources.ts, src/jobs.ts).

export type PlaceKind = 'airport' | 'nature' | 'city' | 'field';
export type PlaceTier = 'hero' | 'high' | 'medium' | 'low';
export type PlaceStatus = 'notBuilt' | 'oldBuilder' | 'newer' | 'upToDate' | 'notReleased';

export interface PlaceSettings {
  includeIntermediateZooms?: boolean;
  sharpAreas?: import('../place/sharpAreas.ts').SharpArea[];
  sceneryFixes?: import('../place/sceneryFixes.ts').SceneryFix[];
  slug: string;
  kind: PlaceKind;
  name: string;
  code?: string;
  lat: number;
  lon: number;
  tier?: PlaceTier;
  imagerySourceId?: string;
  worldReach_km?: number;
  rings?: { pilot?: number; near?: number; far?: number };
  detailZone?: { radius_m?: number; maxZoom?: number };
  features?: boolean;
  treeReach_m?: number;
  budget_mb?: number;
  online?: boolean;
  /** The builds that carry it offline; absent: online only. */
  bundleIn?: import('../place/manifest.ts').BuildTarget[];
  spots?: Partial<Record<SpotKind, SpotSetting>>;
  created: string;
  updated: string;
}

export interface PlaceRow {
  slug: string;
  name: string;
  kind: PlaceKind;
  code: string | null;
  lat: number;
  lon: number;
  status: PlaceStatus;
  buildable: boolean;
  version: number | null;
  builderVersion: number | null;
  bundledVersion: number | null;
  shippable: boolean | null;
  reasons: string[];
  imagerySource: string | null;
  tier: PlaceTier;
  totalBytes: number;
  budget_mb: number;
  updated: string;
  hasSettings: boolean;
  online: boolean;
}

export interface Runway {
  id: string;
  length_ft: number | null;
  width_ft: number | null;
  surface: string | null;
  ends: { id: string; lat: number | null; lon: number | null; true_heading?: number | null; displaced_threshold_ft?: number | null }[];
}

export interface PlaceFile { path: string; bytes: number }
export interface PlaceSource { id: string; licence: string; credit: string | null; commercialRedistribution: string; attributionRequired: string; vintage?: string }
export interface Ring { name: string; file?: string; half_m: number; pixels: number; sourceId?: string; centre?: number[] }
export interface DetailZone { name?: string; x: number; z: number; radius_m: number; maxZoom: number }
export interface FlyingArea { x: number; z: number; half_m: number }
/** The kinds of aircraft with a start spot each (core aircraft.ts, SPOT_KINDS). */
export const SPOT_KINDS = ['rcAirplane', 'rcHelicopter', 'drone', 'airplane', 'helicopter'] as const;
export type SpotKind = (typeof SPOT_KINDS)[number];
export const RC_SPOT_KINDS: readonly SpotKind[] = ['rcAirplane', 'rcHelicopter', 'drone'];
/** A resolved spot, as place.json has it: the pilot only for RC kinds and drones. */
export interface Spot { start: number[]; startHeading_deg: number; pilot?: number[] }
/** A kind's setting (place settings): placed on a runway or at points, or the same as another kind's. */
export type SpotSetting =
  | { runway: string; start: { along: number; across: number }; pilot?: { along: number; across: number; height: number } }
  | { start: [number, number]; heading_deg: number; pilot?: [number, number] }
  | { same: SpotKind };

export interface BuiltPlace {
  slug: string;
  version: number;
  built: string;
  builder: string | null;
  builderVersion: number;
  currentBuilderVersion: number;
  needsRebuild: boolean;
  shippable: boolean;
  reasons: string[];
  syncState: 'synced' | 'stale' | 'unshipped';
  bundledVersion: number | null;
  totalBytes: number;
  dir: string;
  origin: { lat: number; lon: number; elevation_m?: number } | null;
  bounds: { south: number; west: number; north: number; east: number } | null;
  flyingArea: FlyingArea | null;
  worldReach_m: number | null;
  detailZones: DetailZone[];
  detailPolygons: { points: [number, number][]; maxZoom: number }[];
  detailTiles: { z: number; x: number; y: number }[];
  tileSourceId?: string;
  spots: Record<SpotKind, Spot> | null;
  imagery: { rings: Ring[] } | null;
  terrain: { file: string; format?: string; sourceId?: string } | null;
  features: Record<string, { file: string; sourceId?: string } | null> | null;
  sources: PlaceSource[];
  files: PlaceFile[];
}

export interface Poi {
  code: string | null;
  iata: string | null;
  local: string | null;
  name: string;
  city: string | null;
  region: string | null;
  country: string | null;
  lat: number;
  lon: number;
  elevation_ft: number | null;
  faa: { cycle?: string; pattern_altitude_ft?: number | null; ctaf?: string | null; runways: Runway[] } | null;
  place: BuiltPlace | null;
  recipe: { slug: string; worldReach_m: number; imagerySourceId: string | null } | null;
  regionalFeatures: { reach?: Record<'buildings' | 'trees' | 'water', number>; label: string; hasFeatures: boolean; imagerySourceId: string | null } | null;
  recommendedBuild: {
    origin: { lat: number; lon: number };
    airportRadius_m: number;
    rings: { name: string; half: number; pixels: number; centre: number[] }[];
    detailZone: DetailZone | null;
    spots: Record<SpotKind, Spot> | null;
    spotsError: string | null;
    flyingArea: FlyingArea | null;
    flyingAreaHalf: { min: number; max: number };
  } | null;
  nearbyLandmarks: { name: string; kind: string | null; dist_km: number }[];
  cache: { totalBytes: number; tiles: { sourceKey: string; tiles: number; bytes: number; zooms: number[] }[] } | null;
  tileJobs: TileJob[];
}

export interface Track { draft: boolean; released: boolean; stale: boolean; objects: number; id: string; layout: string | null; format: string | null; gates: number; length_m: number; path: [number, number][] }

export interface PlaceDetail {
  spotAreas: import('../place/sharpAreas.ts').SharpArea[];
  starters: import('../place/sharpAreas.ts').SharpArea[];
  native?: number;
  tierCap: number;
  settings: PlaceSettings;
  savedSettings: boolean;
  status: PlaceStatus;
  defaultBudget_mb: number;
  defaultWorld_km: number;
  online: boolean;
  /** The next build's likely files and sizes (placesApi.ts estimateNextBuild). */
  estimate: { files: PlaceFile[]; fromOthers: boolean };
  poi: Poi;
  tracks: Track[];
}

export interface BuildJob {
  id: string;
  slug: string;
  icao: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  stage: string;
  steps: { name: string; at: string }[];
  startedAt: string;
  finishedAt?: string;
  log: string[];
  error?: string;
}

export interface BatchJob {
  id: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  stage: string;
  total: number;
  results: { slug: string; status: string; synced?: boolean }[];
  log: string[];
}

export interface Source {
  id: string;
  name: string;
  provider: string;
  region: string;
  resolution_m: string;
  licence: string;
  commercial_redistribution: string;
  attribution_text: string;
  automated_download: string;
  project_impact: string;
  recommended: boolean;
  terms_url: string;
  kind: 'xyz' | 'wms' | 'terrarium';
  sourceKind: string;
  maxZoom: number;
  bboxes: [number, number, number, number][] | null;
  policy: { level: 'ok' | 'caution' | 'blocked'; msg: string; cap: number };
}

/** A row of the sources table, every column (for the editor). */
export type SourceRow = Record<string, string | number | null> & { id: string; name: string; kind: string };

export interface ProbeResult { id: string; status: 'ok' | 'missing' | 'failed' | 'out_of_area'; covered: boolean; bytes: number; ms: number; error?: string }

export interface TileJob {
  id: string;
  folder: string;
  dir: string;
  label: string;
  source_name: string;
  status: string;
  stats: { total: number; ok: number; missing: number; failed: number; bytes: number };
  zmin: number;
  zmax: number;
  running: boolean;
  ext: string;
  bbox_wgs84: [number, number, number, number] | null;
}

export interface StorageReport {
  data: string;
  total: number;
  parts: { key: 'photos' | 'terrain' | 'places' | 'raw' | 'other'; bytes: number }[];
  cache: { source: string; kind: 'terrain' | 'photos'; zooms: number[]; bytes: number; files: number; usedBy: string[] }[];
  sharedCache?: string;
  scanned: string;
}
