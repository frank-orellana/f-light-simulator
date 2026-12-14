// What the index cannot say about a place: where to stand and start, which photo rings to cut,
// which footprint and land-cover services to ask, and how to read them. The airport itself
// (position, elevation, runways) comes from data/index.sqlite (FAA NASR) by ICAO.
import type { FeatureRecipe, Stand } from './features.ts';

/** A runway in the place's local frame: centre, heading from its first end to its second, length. */
export interface RunwayAxes {
  id: string;
  centre: [number, number];
  /** rad, from true north towards east. */
  heading: number;
  length: number;
  /** [along, across] of a point: along towards the second end, across to the right of that. */
  axes: (x: number, z: number) => { along: number; across: number };
}

/** A point given in a runway's axes: along metres from its middle, across to the right. */
export interface OnRunway { along: number; across: number }

export interface PlaceRecipe {
  /** ICAO (or FAA id) to look up in the index. */
  icao: string;
  slug: string;
  /** Display name; the FAA's, title-cased, when absent. */
  name?: string;
  /**
   * The local frame's origin when it must not be the FAA reference point exactly: a map that
   * already ships with its own (its structures are measured from it).
   */
  origin?: { lat: number; lon: number; elevation_m: number };
  /** Start and pilot, in the axes of this runway ('06/24': along points from 06 towards 24). */
  spawn: { runway: string; start: OnRunway; pilot: OnRunway & { height: number } };
  imagery?: {
    sourceId: string;
    maxZoom: number;
    /** half and pixels as FieldMap.imagery; centre 'pilot' puts the ring on the pilot. */
    rings: { name: string; half: number; pixels: number; centre?: 'pilot' }[];
  };
  features?: (runways: RunwayAxes[]) => FeatureRecipe;
  /** How far around the origin world terrain tiles are baked for this place, m. */
  worldReach_m: number;
  /** Which edition each source is, by sources id (NASR's cycle is filled in from the index). */
  vintage: Record<string, string>;
}

// --- Massachusetts: MassGIS photos and footprints, NOAA C-CAP land cover -----------------

const MA_FOREST: Record<number, Stand> = {
  9: { place: 0, conifers: 0.2, density: 1, height: [10, 22] }, // deciduous: oaks, maples, some white pine
  10: { place: 0, conifers: 0.75, density: 1, height: [9, 24] }, // evergreen: pines, with oaks
  13: { place: 1, conifers: 0.12, density: 0.5, height: [5, 13] }, // forested wetland: red maple, some cedar
  12: { place: 2, conifers: 0.35, density: 0.25, height: [3, 7] }, // scrub: shrubby oaks, pitch pine
};

const MA_FEATURES = {
  footprints: 'https://services1.arcgis.com/hGdibHYSPO59RG1h/ArcGIS/rest/services/Building_Structures/FeatureServer/0',
  footprintsSourceId: 'us-ma-massgis-structures',
  landCover: 'https://gis.eea.mass.gov/imgsvr/rest/services/Hosted/Massachusetts_C_CAP_Land_Cover_High_Res_2016/ImageServer',
  landCoverSourceId: 'us-ma-ccap-2016',
  forest: MA_FOREST,
  // Open water, palustrine and estuarine aquatic beds; 0 (no data) is the sea beyond the coast.
  water: [0, 21, 22, 23],
  buildingReach: 2500,
  treeReach: 1000,
  waterReach: 2500,
};

/** MassGIS 2025 aerial imagery, 15 cm, in three rings: flying area, ground view, around the pilot. */
const MA_IMAGERY: PlaceRecipe['imagery'] = {
  sourceId: 'us-ma-massgis-ortho-2025',
  maxZoom: 20,
  rings: [
    { name: 'far', half: 2500, pixels: 2048 },
    { name: 'near', half: 1000, pixels: 2048 },
    { name: 'pilot', half: 300, pixels: 2048, centre: 'pilot' },
  ],
};

const MA_VINTAGE = { 'us-ma-massgis-ortho-2025': '2025', 'us-ma-massgis-structures': 'current', 'us-ma-ccap-2016': '2016' };

/** Any airport: its buildings within 300 m of a runway's centre line, no trees by the runways. */
const nearRunways = (runways: RunwayAxes[], within: number, past: number) => (x: number, z: number) =>
  runways.some((r) => {
    const { along, across } = r.axes(x, z);
    return Math.abs(along) < r.length / 2 + past && Math.abs(across) < within;
  });

export const RECIPES: PlaceRecipe[] = [
  {
    // Marshfield Municipal (George Harlow Field): the simulator's 'marshfield' map, rebuilt.
    icao: 'KGHG',
    slug: 'marshfield',
    name: 'Marshfield Municipal (George Harlow Field)',
    // The shipped map's origin (core marshfield.ts): the FAA reference point rounded, 8.9 ft.
    origin: { lat: 42.097499, lon: -70.67302, elevation_m: 2.7 },
    // On the runway's north-west half, 185 m before the middle, facing 24; the pilot on the
    // grass between the runway and the parallel taxiway, near the apron.
    spawn: { runway: '06/24', start: { along: -185, across: -8 }, pilot: { along: -200, across: -35, height: 1.7 } },
    imagery: MA_IMAGERY,
    features: () => {
      // Runway axes as the map's tools always measured them: about the origin, 46.09° true.
      const runway = (x: number, z: number) => {
        const h = 46.09 * Math.PI / 180;
        return { along: x * Math.sin(h) + z * Math.cos(h), across: x * Math.cos(h) - z * Math.sin(h) };
      };
      return {
        ...MA_FEATURES,
        airport: (x, z) => {
          // The apron and hangars are 60-270 m north-west of the runway's middle third.
          const { along, across } = runway(x, z);
          return along > -420 && along < 120 && across < -60 && across > -270;
        },
        treeless: (x, z) => {
          // Cleared for the runway (2016 land cover still has trees here): its sides up to the
          // apron and the scrub south-east, and the approaches, 300 m past each end.
          const { along, across } = runway(x, z);
          return Math.abs(along) < 900 && across > -110 && across < 150;
        },
      };
    },
    worldReach_m: 10000,
    vintage: MA_VINTAGE,
  },
  {
    // Plymouth Municipal: two runways, 06/24 and 15/33. Start and pilot are a first guess,
    // not yet checked against the photos.
    icao: 'KPYM',
    slug: 'plymouth',
    name: 'Plymouth Municipal',
    spawn: { runway: '06/24', start: { along: -560, across: 0 }, pilot: { along: -200, across: -45, height: 1.7 } },
    imagery: MA_IMAGERY,
    features: (runways) => ({
      ...MA_FEATURES,
      airport: nearRunways(runways, 300, 0),
      treeless: nearRunways(runways, 110, 300),
    }),
    worldReach_m: 10000,
    vintage: MA_VINTAGE,
  },
];

export const findRecipe = (code: string) => {
  const c = code.trim().toUpperCase();
  return RECIPES.find((r) => r.icao === c || r.icao === `K${c}` || r.slug === code.trim().toLowerCase());
};

export interface RingSpec {
  name: string;
  half: number;
  pixels: number;
  centre?: 'pilot';
}

export interface RingOverrides {
  pilotHalf?: number;
  nearHalf?: number;
  farHalf?: number;
}

/**
 * Auto-scales imagery rings for larger airports (based on runway footprint radius) and applies
 * any explicit manual half-size overrides. Small GA fields (radius <= 950 m) keep compact defaults;
 * large hubs (e.g. KBOS, KLAX) expand `near` to cover the full airfield and bump pixels up to 4096
 * when high-resolution imagery (maxZoom >= 16) is available.
 */
export function resolveImageryRings(
  baseRings: readonly RingSpec[],
  airportRadiusM: number,
  maxZoom: number,
  options?: { autoScale?: boolean; overrides?: RingOverrides },
): RingSpec[] {
  const autoScale = options?.autoScale !== false;
  const ov = options?.overrides;
  const highRes = maxZoom >= 16;

  let rings = baseRings.map((r) => ({ ...r }));

  if (autoScale && airportRadiusM > 950) {
    const near = rings.find((r) => r.name === 'near');
    const pilot = rings.find((r) => r.name === 'pilot');
    const far = rings.find((r) => r.name === 'far');
    if (near) {
      near.half = Math.max(near.half, Math.min(3000, Math.ceil((airportRadiusM + 200) / 100) * 100));
    }
    if (pilot) {
      pilot.half = Math.max(pilot.half, Math.min(700, Math.ceil(Math.max(300, airportRadiusM * 0.28) / 50) * 50));
    }
    if (far && near) {
      far.half = Math.max(far.half, Math.min(5000, Math.ceil((near.half + 1300) / 250) * 250));
    }
  }

  const applyHalf = (name: string, val?: number) => {
    if (val == null || !Number.isFinite(val) || val < 100) return;
    const clamped = Math.round(Math.min(8000, Math.max(100, val)));
    const existing = rings.find((r) => r.name === name);
    if (existing) {
      existing.half = clamped;
    } else {
      rings.push({
        name,
        half: clamped,
        pixels: highRes ? 2048 : 1024,
        ...(name === 'pilot' ? { centre: 'pilot' as const } : {}),
      });
    }
  };
  applyHalf('pilot', ov?.pilotHalf);
  applyHalf('near', ov?.nearHalf);
  applyHalf('far', ov?.farHalf);

  // Keep pixels crisp (up to 4096) when a ring grows large on high-res imagery, and order widest-first.
  for (const r of rings) {
    if (highRes && r.name === 'near' && r.half >= 1400) r.pixels = Math.max(r.pixels, 4096);
    if (highRes && r.name === 'far' && r.half >= 3250) r.pixels = Math.max(r.pixels, 4096);
    if (highRes && r.name === 'pilot' && r.half >= 500) r.pixels = Math.max(r.pixels, 2048);
  }
  rings = rings.sort((a, b) => b.half - a.half);
  return rings;
}

/** Computes a default high-detail world-tile streaming zone (z14/z15) around an airport. */
export function defaultDetailZone(
  name: string,
  x: number,
  z: number,
  airportRadiusM: number,
  highRes: boolean,
): { name: string; x: number; z: number; radius_m: number; maxZoom: number } {
  const radius_m = Math.min(6000, Math.ceil(Math.max(2500, airportRadiusM + 1800) / 250) * 250);
  const maxZoom = highRes && airportRadiusM > 1400 ? 15 : 14;
  return { name, x, z, radius_m, maxZoom };
}

export interface RegionalDefaults {
  label: string;
  imagery?: PlaceRecipe['imagery'];
  features?: (runways: RunwayAxes[]) => FeatureRecipe;
  vintage: Record<string, string>;
}

const US_NAIP_IMAGERY: PlaceRecipe['imagery'] = {
  sourceId: 'us-naip',
  maxZoom: 16,
  rings: [
    { name: 'far', half: 2500, pixels: 2048 },
    { name: 'near', half: 1000, pixels: 2048 },
    { name: 'pilot', half: 300, pixels: 1024, centre: 'pilot' },
  ],
};

const WORLD_S2_IMAGERY: PlaceRecipe['imagery'] = {
  sourceId: 'world-eox-s2cloudless',
  maxZoom: 14,
  rings: [
    { name: 'far', half: 2500, pixels: 1024 },
    { name: 'near', half: 1000, pixels: 1024 },
  ],
};

export const ESA_WORLDCOVER_FOREST: Record<number, Stand> = {
  10: { place: 0, conifers: 0.35, density: 0.9, height: [9, 20] },  // Tree cover
  20: { place: 2, conifers: 0.2, density: 0.25, height: [2.5, 6] }, // Shrubland
  95: { place: 1, conifers: 0.05, density: 0.75, height: [5, 12] }, // Mangroves
};

const ESA_WORLDCOVER_FEATURES = {
  landCoverKind: 'esa-worldcover' as const,
  landCoverSourceId: 'world-esa-worldcover',
  forest: ESA_WORLDCOVER_FOREST,
  water: [0, 80], // 80 = permanent water bodies; 0 = ocean outside land COG tiles
  buildingReach: 0,
  treeReach: 1000,
  waterReach: 2500,
};

/**
 * Automatic regional feature & imagery defaults for airports without a hand-written recipe.
 * - Massachusetts (MA): MassGIS 2025 imagery + MassGIS buildings + NOAA C-CAP trees & water.
 * - Rest of US: USGS/NAIP imagery (Public Domain) + ESA WorldCover 10 m trees & water (CC BY 4.0).
 * - Rest of World: EOX Sentinel-2 cloudless 2016 + ESA WorldCover 10 m trees & water (CC BY 4.0).
 */
export function regionalDefaultsFor(
  state: string | null | undefined,
  country?: string | null,
): RegionalDefaults | undefined {
  const st = (state ?? '').trim().toUpperCase();
  const cc = (country ?? '').trim().toUpperCase();
  if (st === 'MA' || st === 'US-MA') {
    return {
      label: 'MassGIS buildings + NOAA C-CAP trees & water',
      imagery: MA_IMAGERY,
      features: (runways) => ({
        ...MA_FEATURES,
        airport: nearRunways(runways, 300, 0),
        treeless: nearRunways(runways, 110, 300),
      }),
      vintage: MA_VINTAGE,
    };
  }
  if (cc === 'US' || (st && !cc)) {
    return {
      label: 'US NAIP imagery + ESA WorldCover 10 m trees & water',
      imagery: US_NAIP_IMAGERY,
      features: (runways) => ({
        ...ESA_WORLDCOVER_FEATURES,
        airport: nearRunways(runways, 300, 0),
        treeless: nearRunways(runways, 110, 300),
      }),
      vintage: { 'world-esa-worldcover': '2021' },
    };
  }
  if (cc) {
    return {
      label: 'EOX Sentinel-2 2016 imagery + ESA WorldCover 10 m trees & water',
      imagery: WORLD_S2_IMAGERY,
      features: (runways) => ({
        ...ESA_WORLDCOVER_FEATURES,
        airport: nearRunways(runways, 300, 0),
        treeless: nearRunways(runways, 110, 300),
      }),
      vintage: { 'world-eox-s2cloudless': '2016', 'world-esa-worldcover': '2021' },
    };
  }
  return undefined;
}
