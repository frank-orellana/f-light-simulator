// The POI manifest: what geodata builds for a place (places/<slug>/place.json) and the
// list of built places (places/index.json), as the game reads them. docs/POI_MANIFEST.md
// describes every field; core place.ts holds the game's side. The format's versions, build
// targets, tiers and spots come from there, so the two cannot disagree.
//
// Units: metres and degrees, in the simulator's local frame (x east, z north, y up from the
// origin; headings from true north, clockwise). A value converted from its source keeps the raw
// value in a sibling `src` object, the unit in the key: { length_m: 1417.3, src: { length_ft: 4650 } }.

import {
  BUILD_TARGETS, INDEX_SCHEMA, PLACE_SCHEMA, type BuildTarget, type PlaceSpot, type PlaceTier,
} from '@f-light/core/place';
import type { SpotKind } from './simCore.ts';

export { BUILD_TARGETS, INDEX_SCHEMA, PLACE_SCHEMA, type BuildTarget, type PlaceSpot, type PlaceTier };

/**
 * Current build-place algorithm version. Bump whenever the build pipeline output meaningfully
 * improves so geodata flags older POIs as needing a rebuild:
 *   1: initial place builder (FAA NASR + terrain + imagery rings + recipe features)
 *   2: natural OurAirports names, auto regional features, world terrain + imagery tile cascade
 *   3: shared z14 world tree tiles (FLWT v1) for continuous distant forests
 *   4: FAA NASR runway markings, PAPI/VASI, lighting, windsock, and OurAirports frequencies/navaids
 *   5: auto-scaled imagery rings for large airports and high-detail streaming zones (z14–z15)
 *   6: trees.bin is a tree file with a header, species and tiles ('FLTE'); place schema 2
 *   7: trees in a square round the pilot, not the reference point (the tree file counted from it);
 *      place schema 3 (tier, detailPolygons, detailTiles)
 *   8: a start spot per kind of aircraft (spots: RC and full-size airplanes and helicopters,
 *      drones) in place of the one spawn; place schema 4
 *   9: bundleIn, the builds whose package includes the place (from its settings); place schema 5
 *  10: the place's own trees 2.5 km each way round the pilot, not 1 km (recipes.ts TREE_REACH)
 *  11: buildings as a few boxes that do not overlap, not the rectangle around each (footprints.ts)
 *  12: no trees on OpenStreetMap's streets, and the streets themselves (streets.bin); place schema 6
 *  13: trees clear of the pavement beside a street too, except on green ground, and of the map's buildings
 *  14: photos without the bridges the game has itself, their shadows and boats on the water (cleanPhoto.ts); no trees in water
 *  15: water is level in the ground (levelWater.ts); the United States' ground from the USGS's own files (usgsGround.ts)
 *  16: the mountains in sight beyond the drawn ground (farMountains.ts)
 *  17: no trees on slopes over 45° (steep.ts)
 *  18: the trees that Boston, Washington and San Francisco list, where they stand (cityTrees.ts)
 *  19: steep ground in the United States near the places to see from the USGS's 1 m heights, and a mesh that follows walls (usgsFine.ts, terrain.ts)
 *  20: the ground's chunks meet without a step (terrainSeams.ts)
 */
export const BUILDER_VERSION = 20;
export const BUILDER_ID = `geodata build-place ${BUILDER_VERSION}`;

/** Extracts the trailing integer version from a manifest's `builder` string (0 if unknown). */
export function parseBuilderVersion(builder?: string | null): number {
  const m = /\b(\d+)\s*$/.exec((builder ?? '').trim());
  return m ? Number(m[1]) : 0;
}

/** Metres in a foot, exactly. */
export const FT = 0.3048;

/** x, y, z in metres, in the place's local frame. */
export type Vec3 = [number, number, number];

export type PlaceKind = 'airport' | 'landmark' | 'area';


export interface PlaceManifest {
  schema: typeof PLACE_SCHEMA;
  /** Stable id: 'airport:KPYM', 'landmark:wikidata:Q…', 'area:<slug>'. */
  id: string;
  /** Folder name and URL path segment: places/<slug>/. */
  slug: string;
  name: string;
  kind: PlaceKind;
  /** Detail tier; absent: high. Caps every detail area's zoom in the game. */
  tier?: PlaceTier;
  /** Goes up by one each build whose files differ from the last. */
  version: number;
  /** When it was built, ISO 8601 UTC. */
  built: string;
  /** What built it: 'geodata build-place <version>'. */
  builder: string;
  /** The local frame's origin: x east, z north, y up from here. */
  origin: { lat: number; lon: number; elevation_m: number; src?: { elevation_ft?: number } };
  /** The square the place's own files cover (its terrain), half_m either side of the origin. */
  bounds: { half_m: number; south: number; west: number; north: number; east: number };
  airport?: PlaceAirport;
  /**
   * Where each kind of aircraft starts (all five, resolved from the settings) and where its RC
   * pilot stands (RC kinds and drones only); heading from true north, clockwise.
   */
  spots: Record<SpotKind, PlaceSpot>;
  /** The simulator's Poi[]: where terrain is sharpest, and airports levelled (flatten, blend). */
  flatten: PlacePoi[];
  /** The ground view's flying area, when set by hand; absent: a 1.5 km half side around the pilot. */
  flyingArea?: PlaceFlyingArea;
  /** The hour, by the sun, that it is always there; absent: noon. */
  sunHour?: number;
  imagery?: {
    /** Aerial photos, widest first; each sharper one is drawn over the last. */
    rings: ImageryRing[];
    /** The geodata tile job the photos came from, or null when fetched by the builder itself. */
    tileJob: string | null;
  };
  terrain?: { file: string; format: 'FLTR'; sourceId: string };
  /** The mountains in sight beyond the drawn ground (core farMountains.ts) and their one photo; absent: none. */
  mountains?: { file: string; format: 'FLMT'; sourceId: string; photo: string; photoSourceId: string };
  /** The tall buildings of a city in sight (skyline.ts); absent: none. */
  skyline?: { file: string; format: 'FLWP'; sourceId: string };
  features?: {
    /** The simulator's tree file (core treeFile.ts). */
    trees?: FeatureFile & { format: 'FLTE' };
    /** The simulator's BuildingRow[] as JSON. */
    buildings?: FeatureFile;
    /** The simulator's WaterGrid as JSON. */
    water?: FeatureFile;
    /** The simulator's street file (core streetFile.ts), from OpenStreetMap (ODbL, apart from the rest). */
    streets?: FeatureFile & { format: 'FLST' };
  };
  landmarks: PlaceLandmark[];
  /** How far around the origin world terrain tiles should be baked for this place, m. */
  worldReach_m: number;
  /** High-detail streaming zones where world terrain & imagery tiles split past z13 (up to z15 terrain and z19 imagery). */
  detailZones?: PlaceDetailZone[];
  /** The same as polygons (for an airport and its skyline, without the sea between) and as painted z15/z16 tiles. */
  detailPolygons?: PlaceDetailPolygon[];
  detailTiles?: PlaceDetailTile[];
  /** Every source the files were made from, with what its licence asks. */
  sources: PlaceSource[];
  /** Whether it may go into a shipped build, and if not, why. */
  release: { shippable: boolean; reasons: string[] };
  /**
   * The builds whose package includes it (from its settings); empty: online only. Packaging
   * copies only a build's places and checks them against its budget (core placeBundles.ts).
   */
  bundleIn: BuildTarget[];
  /** Every file in the folder but place.json, paths relative to it. */
  files: PlaceFile[];
}

export interface PlaceAirport {
  icao: string | null;
  faaSiteNo: string;
  /** NASR cycle the airport data is from, 'YYYY-MM-DD'. */
  faaCycle: string;
  patternAltitude_m: number | null;
  src?: { patternAltitude_ft?: number | null };
  magVar_deg?: number | null;
  towerType?: string | null;
  ctaf?: string | null;
  windsock?: boolean | null;
  segmentedCircle?: boolean | null;
  beacon?: string | null;
  frequencies?: { type: string; description?: string; mhz: number }[];
  navaids?: { ident: string; name: string; type: string; mhz?: number; khz?: number; lat: number; lon: number }[];
  runways: PlaceRunway[];
}

export interface PlaceRunway {
  /** '06/24'. */
  id: string;
  length_m: number | null;
  width_m: number | null;
  /** FAA surface code: ASPH, CONC, TURF, … */
  surface: string | null;
  /** Runway edge lighting code (HIGH, MED, LOW). */
  edgeLights?: string | null;
  src: { length_ft: number | null; width_ft: number | null };
  ends: PlaceRunwayEnd[];
}

export interface PlaceRunwayEnd {
  /** '06'. */
  id: string;
  trueHeading_deg: number | null;
  lat: number | null;
  lon: number | null;
  elevation_m: number | null;
  displacedThreshold_m: number | null;
  marking?: string | null;
  vgsi?: string | null;
  glideAngle_deg?: number | null;
  approachLights?: string | null;
  reil?: boolean | null;
  ils?: string | null;
  rightTraffic?: boolean | null;
  src: { elevation_ft: number | null; displacedThreshold_ft: number | null };
}

export interface PlacePoi { name: string; x: number; z: number; radius: number; flatten?: number; blend?: number }

/** A square around x, z, half_m either side: where an aircraft may fly, seen from the ground. */
export interface PlaceFlyingArea { x: number; z: number; half_m: number }

export interface PlaceDetailZone {
  name?: string;
  x: number;
  z: number;
  radius_m: number;
  /** Maximum streamed tile zoom inside this zone (through 19 for imagery). */
  maxZoom: number;
}

export interface PlaceDetailPolygon {
  name?: string;
  /** Corners [x, z] in metres, in order round it, at least three. */
  points: [number, number][];
  /** Maximum streamed tile zoom for tiles meeting it. */
  maxZoom: number;
}

/** A painted Web Mercator tile: tiles in and around it stream down to its own zoom. */
export interface PlaceDetailTile { z: number; x: number; y: number }

export interface ImageryRing {
  /** 'far', 'near', 'pilot'. */
  name: string;
  /** JPEG, relative to the place folder: north up, square of side 2 x half_m. */
  file: string;
  half_m: number;
  pixels: number;
  /** Centre [x, z] in metres; the origin when absent. */
  centre?: [number, number];
  sourceId: string;
}

export interface FeatureFile { file: string; sourceId: string }

export interface PlaceLandmark {
  /** 'wikidata:Q118841'. */
  id: string;
  name: string;
  kind: string | null;
  lat: number;
  lon: number;
  x: number;
  z: number;
  size_m: number | null;
  sourceId: string | null;
}

export interface PlaceSource {
  id: string;
  licence: string;
  credit: string | null;
  /** The sources table's value: 'yes', 'no', 'check', … */
  commercialRedistribution: string | null;
  attributionRequired: string | null;
  termsUrl: string | null;
  /** Which edition of the data: a year, a survey, a NASR cycle. */
  vintage: string | null;
}

export interface PlaceFile { path: string; bytes: number; sha256: string }

/** places/index.json: every built place. */
export interface PlaceIndex {
  schema: typeof INDEX_SCHEMA;
  generated: string;
  places: PlaceIndexEntry[];
}

export interface PlaceIndexEntry {
  id: string;
  slug: string;
  name: string;
  kind: PlaceKind;
  /** The origin. */
  lat: number;
  lon: number;
  version: number;
  /** The manifest, relative to places/: '<slug>/place.json'. */
  path: string;
  /** All of the place's files, place.json included. */
  bytes: number;
  shippable: boolean;
  /** As in its place.json. */
  bundleIn: BuildTarget[];
  /** Its picture, beside the index (previews.ts); not in the index of the builds. */
  preview?: string;
}

/** Feet to metres, kept to the millimetre; null stays null. */
export const ftToM = (ft: number | null | undefined): number | null =>
  ft === null || ft === undefined ? null : Math.round(ft * FT * 1000) / 1000;
