// Builds a place for f-light-simulator from its settings (place-settings/<slug>.json, place/settings.ts):
// an airport from data/index.sqlite (FAA NASR, else OurAirports) by its code, or any other place at
// its point, into places/<slug>/ (place.json and its files, docs/POI_MANIFEST.md), then rewrites
// places/index.json. What the settings leave out is the builder's fresh default, never an earlier
// build's. Downloads are cached in data/cache/build, so building again fetches nothing.
//   pnpm places build marshfield               by slug, or by airport code (KGHG); a new airport gets settings
//   pnpm places build KGHG --offline           only what is cached; a missing tile is an error
//   pnpm places build KGHG --only=terrain      some steps: ground, terrain, features, mountains, skyline
//   pnpm places build KGHG --only=mountains    only the mountains in sight, in the place as it is built (place/addToPlace.ts)
//   pnpm places build KBOS --only=skyline      only the tall buildings of a city in sight, the same way (place/skyline.ts)
//   pnpm places build KGHG --world[=km]        also the shared world tiles (default: the settings' reach)
//   pnpm places build KGHG --out=D:/places     another places folder (default data/places, or F_LIGHT_PLACES)
// --source=id|none, --tier, --pilot-half, --near-half, --far-half, --detail-radius, --detail-zoom and
// --flying-area=x,z,half|auto change this run only; edit the settings file to keep a choice.
import { renameSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { warnOfBridges } from './cityLanes.ts';
import { ensureSourcesSeeded, openIndex } from './db.ts';
import { DEFAULT_SOURCES } from './defaultSources.ts';
import { mergeLandmarks } from './landmarks/merge.ts';
import { findAirportByCode, getNearbyNavaids, getOurAirportFrequencies, getOurAirportRunways } from './ourairports.ts';
import { PLACES_DIR, WEB_PLACES_DIR } from './paths.ts';
import { elevation, TERRAIN_SOURCE } from './place/elevation.ts';
import { CITY_TREES } from './place/cityTrees.ts';
import { nearSwitzerland } from './place/swissGround.ts';
import { nearUnitedStates } from './place/usgsGround.ts';
import { cleanerFor } from './place/onDemandTiles.ts';
import { buildSkyline, placeSkyline, SKYLINE_FILE } from './place/skyline.ts';
import { attribution, listFiles, placeSource, sourceRow as rowOf } from './place/placeSources.ts';
import { LIDAR_SOURCE_ID } from './place/airportRoofs.ts';
import { buildFeatures, FEATURE_FILES, STREETS_SOURCE_ID, typesForest, type FeatureRecipe } from './place/features.ts';
import { FOREST_TYPE_SOURCE_ID } from './place/forestTypes.ts';
import { buildImage } from './place/ground.ts';
import { addMountains, addSkyline } from './place/addToPlace.ts';
import { buildMountains, MOUNTAIN_FILES, MOUNTAIN_PHOTO_SOURCE, placeMountains } from './place/farMountains.ts';
import {
  BUILDER_ID, ftToM, PLACE_SCHEMA, type PlaceDetailZone, type PlaceTier,
  type PlaceLandmark, type PlaceManifest, type PlaceRunway,
} from './place/manifest.ts';
import {
  defaultDetailZone, imageryForSource, regionalDefaultsFor, resolveImageryRings, type RingOverrides,
} from './place/recipes.ts';
import { levelledGround } from './place/levelled.ts';
import { HOOVER_CUTS } from './place/hooverDam.ts';
import { checkFlyingArea, closeGround, flattenFor, resolveSpots, roundAll, runwayAxes } from './place/plan.ts';
import {
  DEFAULT_WORLD_KM, findSettings, saveSettings, settingsFromManifest, slugFor, type AreaBox, type PlaceSettings,
} from './place/settings.ts';
import { tileName, geoToLocal, localToGeo, PLACE_TIERS, placeDetailAreas, STREET_FILE_FORMAT, TREE_FILE_FORMAT, type GeoPoint, type WaterGrid } from './place/simCore.ts';
import { writePlacesIndex } from './place/placesIndex.ts';
import { buildTerrain, TERRAIN_HALF } from './place/terrain.ts';
import { isTileAddress, network, TILE } from './place/tiles.ts';
import { planAreas } from './place/sharpAreas.ts';
import { bakeSingleImageryTile, resolveSourcesById, bakeWorldImagery, resolveWorldImagerySources } from './place/worldImagery.ts';
import { bakeSingleTerrainTile, bakeWorldTiles } from './place/worldTerrain.ts';
import { bakeWorldTrees } from './place/worldTrees.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const BUILDER = BUILDER_ID;
type Step = 'ground' | 'terrain' | 'features' | 'mountains' | 'skyline';

// --- Arguments ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const flag = (name: string) => {
  const a = args.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  return a === undefined ? undefined : a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
};
const code = args.find((a) => !a.startsWith('--'));
if (!code) {
  console.error('usage: pnpm places build <slug | ICAO> [--source=id|none] [--offline] [--no-cache] [--clean] [--only=ground,terrain,features,mountains,skyline] [--world[=km]] [--flying-area=x,z,half|auto] [--tier=hero|high|medium|low] [--out=dir]');
  process.exit(1);
}
network.offline = flag('offline') !== undefined;
network.noCache = flag('no-cache') !== undefined;
const clean = flag('clean') !== undefined;
if (network.offline && network.noCache) {
  throw new Error('Cannot combine --offline and --no-cache');
}
const only = flag('only')?.split(',').filter(Boolean);
const noFeatures = flag('no-features') !== undefined;
const stepAsked = (s: Step) => !only || only.includes(s);
const doStep = (s: Step) => stepAsked(s) && !(s === 'features' && noFeatures);
const placesDir = flag('out') || PLACES_DIR;
const sourceOverride = flag('source')?.trim() || undefined;
const numFlag = (name: string): number | undefined => {
  const v = flag(name);
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const tierFlag = flag('tier') || undefined;
if (tierFlag !== undefined && !(PLACE_TIERS as readonly string[]).includes(tierFlag)) {
  throw new Error(`--tier=${tierFlag}: one of ${PLACE_TIERS.join(', ')}`);
}
const detailRadiusFlag = numFlag('detail-radius');
const detailZoomFlag = numFlag('detail-zoom');

// --- The place's saved ----------------------------------------------------------------

const readManifest = (slug: string): PlaceManifest | undefined => {
  const f = join(placesDir, slug, 'place.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as PlaceManifest : undefined;
};
/** Saved settings; else a place built before settings existed gets what its build chose; else none yet (a new airport). */
let saved: PlaceSettings | null = findSettings(code);
if (!saved) {
  const built = readManifest(slugFor(code));
  if (built) {
    saved = saveSettings(built.slug, {}, settingsFromManifest(built));
    console.log(`Settings saved from the last build: place-settings/${built.slug}.json`);
  }
}
const isAirport = !saved || saved.kind === 'airport';
const lookupCode = (saved?.code ?? code).toUpperCase();

// --- The airport, from the index ---------------------------------------------------------

const db = openIndex();
ensureSourcesSeeded(db, DEFAULT_SOURCES);
const part = only?.join();
if (part === 'mountains' || part === 'skyline') {
  const slug = saved?.slug ?? slugFor(code);
  if (!readManifest(slug)) throw new Error(`${slug} is not built in ${placesDir}: --only=${part} adds to a built place`);
  console.log(`${slug}: ${part}`);
  const built = await (part === 'mountains' ? addMountains : addSkyline)(db, join(placesDir, slug));
  console.log(`place.json: version ${built.version}, ${built.files.length} files\nindex.json: ${writePlacesIndex(placesDir)} places`);
  process.exit(0);
}
interface AirportRow {
  site_no: string; id: string; icao: string | null; name: string; state: string | null; country: string | null; lat: number; lon: number;
  elevation_ft: number | null; pattern_altitude_ft: number | null; cycle: string;
  mag_var: number | null; tower_type: string | null; ctaf: string | null;
  windsock: number | null; segmented_circle: number | null; beacon: string | null;
}
const faaAirport = isAirport
  ? db.prepare(`SELECT site_no, id, icao, name, state, country, lat, lon, elevation_ft, pattern_altitude_ft, cycle,
  mag_var, tower_type, ctaf, windsock, segmented_circle, beacon
  FROM airports WHERE icao = ? OR id = ? ORDER BY (icao = ?) DESC LIMIT 1`)
    .get(lookupCode, lookupCode.replace(/^K/, ''), lookupCode) as unknown as AirportRow | undefined
  : undefined;

const ourAirport = isAirport ? await findAirportByCode(faaAirport?.icao ?? faaAirport?.id ?? lookupCode, db).catch(() => null) : null;
if (isAirport && !faaAirport && !ourAirport) {
  throw new Error(`${lookupCode} was not found in FAA NASR (data/index.sqlite) or OurAirports`);
}

const airportSourceId = faaAirport ? 'faa-nasr' : 'ourairports';
const airport: AirportRow | undefined = !isAirport ? undefined : faaAirport ?? {
  site_no: '',
  id: ourAirport!.local || ourAirport!.code || ourAirport!.ident,
  icao: ourAirport!.code || ourAirport!.ident,
  name: ourAirport!.name,
  state: ourAirport!.region?.startsWith('US-') ? ourAirport!.region.slice(3) : null,
  country: ourAirport!.country || null,
  lat: ourAirport!.lat,
  lon: ourAirport!.lon,
  elevation_ft: ourAirport!.elevation_ft,
  pattern_altitude_ft: null,
  cycle: 'ourairports',
  mag_var: null,
  tower_type: null,
  ctaf: null,
  windsock: null,
  segmented_circle: null,
  beacon: null,
};

const title = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
if (!saved) {
  // A new airport: its settings start from the index, all on Default.
  const slug = slugFor(airport!.icao ?? airport!.id);
  saved = saveSettings(slug, {}, {
    slug, kind: 'airport', name: ourAirport?.name ?? title(airport!.name), code: airport!.icao ?? airport!.id, lat: airport!.lat, lon: airport!.lon,
  });
  console.log(`New settings: place-settings/${slug}.json`);
}
const place: PlaceSettings = saved;
const label = airport ? (airport.icao ?? airport.id) : place.slug;

const runways: PlaceRunway[] = !airport ? [] : faaAirport
  ? (() => {
    const runwayRows = db.prepare('SELECT id, length_ft, width_ft, surface, edge_lights FROM runways WHERE site_no = ? ORDER BY id')
      .all(faaAirport.site_no) as unknown as {
      id: string; length_ft: number | null; width_ft: number | null; surface: string | null; edge_lights: string | null;
    }[];
    const endRows = db.prepare(`SELECT runway, id, true_heading, lat, lon, elevation_ft, displaced_threshold_ft, right_traffic,
      marking, vgsi, glide_angle, approach_lights, reil, ils_type
      FROM runway_ends WHERE site_no = ? ORDER BY runway, id`).all(faaAirport.site_no) as unknown as {
      runway: string; id: string; true_heading: number | null; lat: number | null; lon: number | null;
      elevation_ft: number | null; displaced_threshold_ft: number | null; right_traffic: number | null;
      marking: string | null; vgsi: string | null; glide_angle: number | null;
      approach_lights: string | null; reil: number | null; ils_type: string | null;
    }[];
    return runwayRows.map((r) => ({
      id: r.id,
      length_m: ftToM(r.length_ft),
      width_m: ftToM(r.width_ft),
      surface: r.surface,
      ...(r.edge_lights ? { edgeLights: r.edge_lights } : {}),
      src: { length_ft: r.length_ft, width_ft: r.width_ft },
      ends: endRows.filter((e) => e.runway === r.id).map((e) => ({
        id: e.id,
        trueHeading_deg: e.true_heading,
        lat: e.lat,
        lon: e.lon,
        elevation_m: ftToM(e.elevation_ft),
        displacedThreshold_m: ftToM(e.displaced_threshold_ft),
        ...(e.marking ? { marking: e.marking } : {}),
        ...(e.vgsi ? { vgsi: e.vgsi } : {}),
        ...(e.glide_angle != null ? { glideAngle_deg: e.glide_angle } : {}),
        ...(e.approach_lights ? { approachLights: e.approach_lights } : {}),
        ...(e.reil === 1 ? { reil: true } : {}),
        ...(e.ils_type ? { ils: e.ils_type } : {}),
        ...(e.right_traffic === 1 ? { rightTraffic: true } : {}),
        src: { elevation_ft: e.elevation_ft, displacedThreshold_ft: e.displaced_threshold_ft },
      })),
    }));
  })()
  : (await getOurAirportRunways(ourAirport!.ident, {
    lat: ourAirport!.lat, lon: ourAirport!.lon, elevation_ft: ourAirport!.elevation_ft,
  })).map((r) => ({
    id: r.id,
    length_m: ftToM(r.length_ft),
    width_m: ftToM(r.width_ft),
    surface: r.surface,
    ...(r.edge_lights ? { edgeLights: r.edge_lights } : {}),
    src: { length_ft: r.length_ft, width_ft: r.width_ft },
    ends: r.ends.map((e) => ({
      id: e.id,
      trueHeading_deg: e.true_heading,
      lat: e.lat,
      lon: e.lon,
      elevation_m: ftToM(e.elevation_ft),
      displacedThreshold_m: ftToM(e.displaced_threshold_ft),
      src: { elevation_ft: e.elevation_ft, displacedThreshold_ft: e.displaced_threshold_ft },
    })),
  }));

// Offline too: from the lists in the cache, and a place built without them says so.
const frequencies = ourAirport ? await getOurAirportFrequencies(ourAirport.ident, network.offline) : [];
const navaids = airport ? await getNearbyNavaids(airport.lat, airport.lon, 55, 12, network.offline) : [];

/** Ground height at a point, m: Terrarium at its finest zoom. */
async function groundAt(lat: number, lon: number): Promise<number> {
  const n = TILE * 2 ** 15;
  const px = (lon + 180) / 360 * n;
  const r = lat * Math.PI / 180;
  const py = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  return Math.max(0, Math.round(await elevation(15, px, py) * 10) / 10);
}

const origin: GeoPoint = place.origin
  ? { lat: place.origin.lat, lon: place.origin.lon, elevation: place.origin.elevation_m }
  : airport
    ? { lat: airport.lat, lon: airport.lon, elevation: ftToM(airport.elevation_ft) ?? 0 }
    : { lat: place.lat, lon: place.lon, elevation: await groundAt(place.lat, place.lon) };

/** The region, for its sources: the airport's; for another place, the nearest indexed airport's, else anywhere. */
const region = airport ?? (db.prepare(`SELECT state, country FROM airports WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
  ORDER BY (lat - ?) * (lat - ?) + (lon - ?) * (lon - ?) LIMIT 1`)
  .get(place.lat - 1, place.lat + 1, place.lon - 1.5, place.lon + 1.5, place.lat, place.lat, place.lon, place.lon) as unknown as
  { state: string | null; country: string | null } | undefined) ?? { state: null, country: 'ZZ' };

// --- Geometry in the local frame ---------------------------------------------------------

const mm = (v: number) => Math.round(v * 1000) / 1000;

const axes = runwayAxes(origin, runways);

const flatten = airport ? flattenFor(airport.icao ?? airport.id, axes) : closeGround(place.name, place.sharpAreas ?? []);

const main = roundAll(flatten), airportRadiusM = main?.radius ?? 700;
const regional = regionalDefaultsFor(region.state, region.country);

/** Photos baked into the place: the settings' source (or --source); none means the game streams world photos. */
const imagerySourceId = sourceOverride === 'none' ? undefined : sourceOverride ?? place.imagerySourceId;
const ringOverrides: RingOverrides = {
  pilotHalf: numFlag('pilot-half') ?? place.rings?.pilot,
  nearHalf: numFlag('near-half') ?? place.rings?.near,
  farHalf: numFlag('far-half') ?? place.rings?.far,
};
const drawn = place.sharpAreas ?? [];
const source = drawn.length && imagerySourceId ? resolveSourcesById(db, [imagerySourceId])[0] : undefined;
const baseImagery = !drawn.length && imagerySourceId ? imageryForSource(imagerySourceId) : undefined;
const imageryPlan = baseImagery && {
  ...baseImagery,
  rings: resolveImageryRings(baseImagery.rings, airportRadiusM, baseImagery.maxZoom, { overrides: ringOverrides }),
};

const boxTest = (boxes: AreaBox[] | undefined) => boxes?.length
  ? (x: number, z: number) => boxes.some((b) => {
    const h = b.heading_deg * Math.PI / 180;
    const dx = x - b.centre[0], dz = z - b.centre[1];
    const along = dx * Math.sin(h) + dz * Math.cos(h), across = dx * Math.cos(h) - dz * Math.sin(h);
    return along > b.along[0] && along < b.along[1] && across > b.across[0] && across < b.across[1];
  })
  : undefined;
const wantFeatures = place.features !== false && !noFeatures;
const features: FeatureRecipe | undefined = wantFeatures && regional?.features
  ? (() => {
    const f = regional.features(axes);
    return {
      ...f,
      airport: boxTest(place.featureAreas?.airport) ?? f.airport,
      treeless: boxTest(place.featureAreas?.treeless) ?? f.treeless,
      treeReach: place.treeReach_m ?? f.treeReach,
      waterSource: place.waterSource ?? f.waterSource,
    };
  })()
  : undefined;
const worldReach_m = (place.worldReach_km ?? DEFAULT_WORLD_KM) * 1000;
const vintage: Record<string, string> = {
  ...regional?.vintage, ...(place.airportScan && { [LIDAR_SOURCE_ID]: /_(20\d\d)$/.exec(place.airportScan)?.[1] ?? place.airportScan }),
};

/** Each kind of aircraft's start spot, from the settings (plan.ts, resolveSpots). */
const spots = (() => {
  try {
    return resolveSpots(place.spots, axes, Boolean(airport));
  } catch (e) {
    throw new Error(`${label}: ${(e as Error).message}`);
  }
})();
/** The RC airplane's pilot: the pilot photo ring and the tree square are centred on them. */
const pilot = spots.rcAirplane.pilot!;

/** The ground view's flying area: --flying-area=x,z,half (or 'auto'), else the settings'. */
const flyingArea = (() => {
  const given = flag('flying-area');
  if (given === 'auto') return undefined;
  if (!given) {
    if (!place.flyingArea) return undefined;
    const kept = checkFlyingArea(place.flyingArea, spots);
    if ('area' in kept) return kept.area;
    console.log(`Flying area reset to the default: ${kept.error}`); // e.g. the start moved
    return undefined;
  }
  const [x, z, half_m] = given.split(',').map(Number);
  const checked = checkFlyingArea({ x, z, half_m }, spots);
  if ('error' in checked) throw new Error(checked.error);
  return checked.area;
})();

const highResImagery = (imageryPlan?.maxZoom ?? 14) >= 16;
const defaultZones: PlaceDetailZone[] | undefined = (() => {
  const cx = main?.x ?? 0;
  const cz = main?.z ?? 0;
  const radius = detailRadiusFlag ?? place.detailZone?.radius_m;
  const zoom = detailZoomFlag ?? place.detailZone?.maxZoom;
  if (radius === 0 || (zoom !== undefined && zoom <= 13)) return undefined;
  const def = defaultDetailZone(label, cx, cz, airportRadiusM, highResImagery);
  return [{
    ...def,
    radius_m: Math.round(Math.min(10000, Math.max(500, radius ?? def.radius_m))),
    maxZoom: Math.min(15, Math.max(14, Math.round(zoom ?? def.maxZoom))),
  }];
})();
const tier = (tierFlag ?? place.tier) as PlaceTier | undefined;
if (drawn.some(a => a.bundled) && imagerySourceId && !source) throw new Error(`No tile source for ${imagerySourceId}`);
const outDir = join(placesDir, place.slug);
const localTerrain = doStep('terrain') || (!clean && existsSync(join(outDir, 'terrain.bin')));
const plan = planAreas(origin, drawn, tier, source?.maxZoom, localTerrain ? TERRAIN_HALF : 0, place.includeIntermediateZooms);
const detailZones = drawn.length ? plan.zones : defaultZones;
const detailPolygons = drawn.length ? plan.polygons : place.detailPolygons;
const detailTiles = drawn.length ? plan.painted : place.detailTiles;
placeDetailAreas({ id: code, tier, detailZones, detailPolygons, detailTiles });

const manifestPath = join(outDir, 'place.json');
const previous = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) as PlaceManifest : undefined;
// In a copy without the FAA's data an airport would lose its beacon, windsock and approach lights, with no word of it.
const bundledPath = join(WEB_PLACES_DIR, place.slug, 'place.json');
const known = previous ?? (existsSync(bundledPath) ? JSON.parse(readFileSync(bundledPath, 'utf8')) as PlaceManifest : undefined);
if (!faaAirport && known?.airport?.faaSiteNo) throw new Error(`${place.slug} was built with the FAA's airport data, which this copy has not: pnpm airports, then build again`);
if (!stepAsked('ground') && (drawn.length || existsSync(join(outDir, 'tiles')))) throw new Error('Sharp areas require the ground build step');
if (clean && existsSync(outDir)) {
  console.log(`Cleaning previous build: ${outDir}`);
  rmSync(outDir, { recursive: true, force: true });
}
mkdirSync(outDir, { recursive: true });
console.log(`${label} → ${outDir}${network.offline ? ' (offline)' : ''}${network.noCache ? ' (no-cache)' : ''}${clean ? ' (clean)' : ''}`);

// --- Sources -----------------------------------------------------------------------------

const sourceRow = (id: string) => rowOf(db, id);

// --- Build -------------------------------------------------------------------------------

const ringCentre = (centre?: 'pilot'): [number, number] | undefined =>
  centre === 'pilot' ? [Math.round(pilot[0]), Math.round(pilot[2])] : undefined;

const worldKm = flag('world');
const noWorldImagery = flag('no-world-imagery') !== undefined;
const forceWorldImagery = flag('force-world-imagery') !== undefined;
const noWorldTrees = flag('no-world-trees') !== undefined;
const forceWorldTrees = flag('force-world-trees') !== undefined;
const worldImagerySources = worldKm !== undefined && !noWorldImagery
  ? resolveWorldImagerySources(db, imagerySourceId, { isUs: region.country === 'US' || !!region.state })
  : [];
const doWorldTrees = worldKm !== undefined && !noWorldTrees && !noFeatures
  && !!(features?.landCover || features?.landCoverKind === 'esa-worldcover');
const plannedSteps = [
  ...(plan.photos.length ? ['Sharp areas'] : []),
  ...(imageryPlan && doStep('ground') ? ['Imagery'] : []),
  ...(features && doStep('features') ? ['Features'] : []),
  ...(doStep('terrain') ? ['Terrain'] : []),
  ...(doStep('mountains') ? ['Mountains'] : []),
  ...(doStep('skyline') ? ['Skyline'] : []),
  ...(worldKm !== undefined ? ['World terrain'] : []),
  ...(worldImagerySources.length ? ['World imagery'] : []),
  ...(doWorldTrees ? ['World trees'] : []),
  'Manifest',
];
let stepIndex = 0;
const markStep = (label: string) => {
  stepIndex++;
  console.log(`[step ${stepIndex}/${plannedSteps.length}] ${label}`);
};

const photoCredits = new Set<string>();
/** The ground tiles that it asks for stay with the others: in the folder of --out, often the web app's own, they would be files of nobody. */
const cleanPhoto = cleanerFor(db, PLACES_DIR);
if (stepAsked('ground')) {
  const tileDir = join(outDir, 'tiles');
  if (plan.photos.length && source) {
    markStep('Sharp areas');
    const policy = sourceRow(source.id)?.automated_download;
    if (!policy?.startsWith('yes')) throw new Error(`Download blocked: ${source.id}`);
    const cascade = resolveWorldImagerySources(db, source.id, { isUs: region.country === 'US' || !!region.state }).filter(s => {
      const row = sourceRow(s.id);
      return s.id === source.id || (row?.automated_download?.startsWith('yes') && row.commercial_redistribution === 'yes' && row.verification?.startsWith('verified'));
    });
    const write = (path: string, data: Uint8Array) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, data);
    };
    // Stage beside the place, so a missing source tile cannot publish a partial package.
    const stage = join(placesDir, '.' + place.slug + '-tiles');
    rmSync(stage, { recursive: true, force: true });
    try {
      for (const t of plan.photos) {
        const lacking = new Set<string>();
        const bytes = await bakeSingleImageryTile(t, cascade, { used: photoCredits, lacking, requireComplete: true, pixels: plan.photoPixels.get(tileName(t)), clean: cleanPhoto });
        // It stays with the place, and goes to players with it: not from a coarser source because a better one is down.
        if (lacking.size) {
          throw new Error(`${place.slug} not built: ${[...lacking].join(' and ')} did not answer for photo ${tileName(t)}, and a coarser source's would be in its place. `
            + 'The place stays as it was, and the photos downloaded are kept: build again when it answers.');
        }
        if (!bytes) throw new Error(`Missing ${source.id} tile ${tileName(t)}`);
        write(join(stage, 'imagery', tileName(t) + '.jpg'), bytes);
      }
      for (const t of plan.terrain) write(join(stage, 'terrain', tileName(t) + '.bin'), await bakeSingleTerrainTile(t));
      rmSync(tileDir, { recursive: true, force: true });
      renameSync(stage, tileDir);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  } else if (existsSync(tileDir)) rmSync(tileDir, { recursive: true, force: true });
}
if (imageryPlan && doStep('ground')) {
  markStep('Imagery');
  const src = sourceRow(imageryPlan.sourceId);
  const tiles = src?.sample_url ?? src?.endpoint;
  if (!isTileAddress(tiles)) throw new Error(`${imageryPlan.sourceId}: no {z}/{x}/{y} tile URL in the sources table`);
  for (const ring of imageryPlan.rings) {
    await buildImage(origin, { file: `${ring.name}.jpg`, half: ring.half, pixels: ring.pixels, centre: ringCentre(ring.centre) },
      { cacheKey: imageryPlan.sourceId, tiles, maxZoom: imageryPlan.maxZoom }, outDir, cleanPhoto);
  }
}
// What the settings no longer ask for goes: photo rings with no photos chosen, scenery turned off.
if (!imageryPlan && stepAsked('ground')) {
  for (const f of readdirSync(outDir)) if (/^(far|near|pilot)\.jpg$/.test(f)) rmSync(join(outDir, f));
}
if (!features && stepAsked('features')) {
  for (const f of Object.values(FEATURE_FILES)) rmSync(join(outDir, f), { force: true });
}
let builtWaterSourceId: string | undefined;
let treeSourceIds = (previous?.sources ?? []).map((s) => s.id).filter((id) => CITY_TREES.some((list) => list.source === id));
if (features && doStep('features')) {
  markStep('Features');
  const src = imageryPlan && sourceRow(imageryPlan.sourceId), tiles = src?.sample_url ?? src?.endpoint;
  const photo = imageryPlan && isTileAddress(tiles) ? { sourceId: imageryPlan.sourceId, tiles, maxZoom: imageryPlan.maxZoom } : undefined;
  const airportScan = place.airportScan ? { project: place.airportScan, photo } : undefined;
  const built = await buildFeatures({ slug: place.slug, origin, outDir, pilot: [pilot[0], pilot[2]], fixes: place.sceneryFixes }, { ...features, airportScan });
  ({ waterSourceId: builtWaterSourceId, treeSourceIds } = built);
}
// After the features: the airport's levelling leaves the place's water alone.
if (doStep('terrain')) {
  markStep('Terrain');
  const file = join(outDir, FEATURE_FILES.water), water: WaterGrid | undefined = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  // OpenStreetMap's (it has outlines) stays out of the ground (docs/DECISIONS.md).
  await buildTerrain(origin, flatten, axes, water?.outlines ? undefined : water, outDir, 'terrain.bin', levelledGround(), HOOVER_CUTS);
}
if (doStep('mountains')) {
  markStep('Mountains');
  await buildMountains(origin, resolveSourcesById(db, [MOUNTAIN_PHOTO_SOURCE])[0], outDir);
}
if (doStep('skyline')) {
  markStep('Skyline');
  await buildSkyline(db, origin, outDir);
}

if (worldKm !== undefined) {
  markStep('World terrain');
  const radius = worldKm ? Number(worldKm) * 1000 : worldReach_m;
  await bakeWorldTiles(place.slug, origin, radius, flag('world-out') || join(placesDir, 'tiles', 'terrain'), { force: network.noCache });
  if (worldImagerySources.length) {
    markStep('World imagery');
    await bakeWorldImagery(
      place.slug,
      origin,
      radius,
      worldImagerySources,
      flag('world-imagery-out') || join(placesDir, 'tiles', 'imagery'),
      { force: forceWorldImagery || network.noCache, clean: cleanerFor(db, placesDir) },
    );
  }
  if (doWorldTrees && features) {
    markStep('World trees');
    await bakeWorldTrees(
      place.slug,
      origin,
      radius,
      {
        id: features.landCoverSourceId,
        kind: features.landCoverKind,
        landCoverUrl: features.landCover,
        forest: features.forest,
      },
      flag('world-trees-out') || join(placesDir, 'tiles', 'trees'),
      { force: forceWorldTrees || network.noCache },
    );
  }
}
markStep('Manifest');

// --- The manifest ------------------------------------------------------------------------

const has = (file: string) => existsSync(join(outDir, file));

const imagery = imageryPlan?.rings.every((r) => has(`${r.name}.jpg`))
  ? {
    rings: imageryPlan.rings.map((r) => ({
      name: r.name, file: `${r.name}.jpg`, half_m: r.half, pixels: r.pixels,
      ...(r.centre ? { centre: ringCentre(r.centre) } : {}), sourceId: imageryPlan.sourceId,
    })),
    tileJob: null,
  }
  : undefined;
const terrain = has('terrain.bin') ? { file: 'terrain.bin', format: 'FLTR' as const, sourceId: TERRAIN_SOURCE } : undefined;
const mountains = has(MOUNTAIN_FILES.mesh) ? placeMountains() : undefined;
const skyline = has(SKYLINE_FILE) ? placeSkyline(origin) : undefined;
const featureFiles = features && {
  ...(has(FEATURE_FILES.trees) ? { trees: { file: FEATURE_FILES.trees, format: TREE_FILE_FORMAT, sourceId: features.landCoverSourceId } } : {}),
  ...(has(FEATURE_FILES.buildings) && features.footprintsSourceId
    ? { buildings: { file: FEATURE_FILES.buildings, sourceId: features.footprintsSourceId } }
    : {}),
  ...(has(FEATURE_FILES.water) ? { water: { file: FEATURE_FILES.water, sourceId: builtWaterSourceId ?? (doStep('features') ? undefined : previous?.features?.water?.sourceId) ?? features.landCoverSourceId } } : {}),
  ...(has(FEATURE_FILES.streets) ? { streets: { file: FEATURE_FILES.streets, format: STREET_FILE_FORMAT, sourceId: STREETS_SOURCE_ID } } : {}),
};

const half = TERRAIN_HALF;
const [south, west] = localToGeo(origin, -half, -half);
const [north, east] = localToGeo(origin, half, half);

const landmarks: PlaceLandmark[] = mergeLandmarks((db.prepare(`SELECT id, name, kind, lat, lon, size_m, source FROM landmarks
  WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY id`).all(south, north, west, east) as unknown as {
  id: string; name: string; kind: string | null; lat: number; lon: number; size_m: number | null; source: string | null;
}[]).map((l) => {
  const [x, z] = geoToLocal(origin, l.lat, l.lon);
  return { id: l.id, name: l.name, kind: l.kind, lat: l.lat, lon: l.lon, x: mm(x), z: mm(z), size_m: l.size_m, sourceId: l.source };
}));

const used = [...new Set([
  ...(airport ? [airportSourceId] : []),
  ...(imagery && imageryPlan ? [imageryPlan.sourceId] : []),
  ...photoCredits,
  ...(terrain || plan.terrain.length ? [TERRAIN_SOURCE, ...(nearSwitzerland(origin.lat, origin.lon) ? ['ch-swissalti3d'] : []), ...(nearUnitedStates(origin.lat, origin.lon) ? ['us-3dep-dem-10m'] : [])] : []),
  ...(mountains ? [mountains.sourceId, mountains.photoSourceId] : []),
  ...(skyline ? [skyline.sourceId] : []),
  ...Object.values(featureFiles ?? {}).map((f) => f.sourceId),
  ...(featureFiles?.buildings && place.airportScan ? [LIDAR_SOURCE_ID] : []),
  ...(features && featureFiles?.trees && typesForest(features) ? [FOREST_TYPE_SOURCE_ID] : []),
  ...(featureFiles?.trees ? treeSourceIds : []),
  ...landmarks.flatMap((l) => (l.sourceId ? [l.sourceId] : [])),
])];
const reasons: string[] = [];
const sources = used.map((id) => {
  const made = placeSource(db, id, region.country === 'US' || !!region.state, id === 'faa-nasr' && airport ? airport.cycle : vintage[id] ?? null);
  reasons.push(...made.reasons);
  return made.source;
});
writeFileSync(join(outDir, 'ATTRIBUTION.txt'), attribution(db, sources));
const files = listFiles(outDir);

/** What changes place.json without changing a file: a new version too, or the game keeps its cached copy. */
const settings = (m: Pick<PlaceManifest, 'spots' | 'tier' | 'flyingArea' | 'detailZones' | 'detailPolygons' | 'detailTiles' | 'bundleIn' | 'sunHour'>) =>
  JSON.stringify([m.spots, m.tier, m.flyingArea, m.detailZones, m.detailPolygons, m.detailTiles, m.bundleIn, m.sunHour]);
// The builds that pack this place, as its settings say; packaging refuses an unshippable one.
const bundleIn = place.bundleIn ?? [];
if (bundleIn.length && reasons.length) console.warn(`bundleIn: ${bundleIn.join(', ')}, but the place is not shippable, so no build may bundle it`);
const sameFiles = !clean && previous && settings(previous) === settings({ spots, tier, flyingArea, detailZones, detailPolygons, detailTiles, bundleIn, sunHour: place.sunHour })
  && JSON.stringify(previous.files) === JSON.stringify(files) && previous.builder === BUILDER;

const manifest: PlaceManifest = {
  schema: PLACE_SCHEMA,
  id: airport ? `airport:${airport.icao ?? airport.id}` : `area:${place.slug}`,
  slug: place.slug,
  name: place.name,
  kind: airport ? 'airport' : 'area',
  ...(tier ? { tier } : {}),
  version: previous ? previous.version + (sameFiles ? 0 : 1) : 1,
  built: sameFiles ? previous.built : new Date().toISOString(),
  builder: BUILDER,
  origin: {
    lat: origin.lat, lon: origin.lon, elevation_m: origin.elevation,
    ...(place.origin || !airport ? {} : { src: { elevation_ft: airport.elevation_ft ?? undefined } }),
  },
  bounds: { half_m: half, south, west, north, east },
  ...(airport ? {
    airport: {
      icao: airport.icao,
      faaSiteNo: airport.site_no,
      faaCycle: airport.cycle,
      patternAltitude_m: ftToM(airport.pattern_altitude_ft),
      src: { patternAltitude_ft: airport.pattern_altitude_ft },
      ...(airport.mag_var != null ? { magVar_deg: airport.mag_var } : {}),
      ...(airport.tower_type ? { towerType: airport.tower_type } : {}),
      ...(airport.ctaf ? { ctaf: airport.ctaf } : {}),
      ...(airport.windsock != null ? { windsock: airport.windsock === 1 } : {}),
      ...(airport.segmented_circle != null ? { segmentedCircle: airport.segmented_circle === 1 } : {}),
      ...(airport.beacon ? { beacon: airport.beacon } : {}),
      ...(frequencies.length ? { frequencies } : {}),
      ...(navaids.length ? { navaids } : {}),
      runways,
    },
  } : {}),
  spots,
  flatten,
  ...(flyingArea ? { flyingArea } : {}),
  ...(place.sunHour !== undefined ? { sunHour: place.sunHour } : {}),
  ...(imagery ? { imagery } : {}),
  ...(terrain ? { terrain } : {}),
  ...(mountains ? { mountains } : {}),
  ...(skyline ? { skyline } : {}),
  ...(featureFiles ? { features: featureFiles } : {}),
  landmarks,
  worldReach_m,
  ...(detailZones?.length ? { detailZones } : {}),
  ...(detailPolygons?.length ? { detailPolygons } : {}),
  ...(detailTiles?.length ? { detailTiles } : {}),
  sources,
  release: { shippable: reasons.length === 0, reasons },
  bundleIn,
  files,
};
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`place.json: version ${manifest.version}, ${files.length} files, `
  + (manifest.release.shippable ? 'shippable' : `not shippable: ${reasons.join('; ')}`));

// --- places/index.json -------------------------------------------------------------------

console.log(`index.json: ${writePlacesIndex(placesDir)} places`);
warnOfBridges(placesDir, place.slug);
