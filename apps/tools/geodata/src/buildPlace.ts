// Builds a place for f-light-simulator: its airport from data/index.sqlite (FAA NASR) by ICAO,
// plus what its recipe (place/recipes.ts) adds, into places/<slug>/ (place.json and its files,
// docs/POI_MANIFEST.md), then rewrites places/index.json. Downloads are cached in
// data/cache/build, so building again fetches nothing.
//   pnpm build-place KPYM                     everything but the world tiles
//   pnpm build-place KGHG --offline           only what is cached; a missing tile is an error
//   pnpm build-place KGHG --only=terrain      some steps: ground, terrain, features
//   pnpm build-place KGHG --world[=km]        also the shared world terrain tiles (default: worldReach)
//   pnpm build-place KGHG --out=D:/places     another places folder (default data/places, or F_LIGHT_PLACES)
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { openIndex } from './db.ts';
import { findAirportByCode, getNearbyNavaids, getOurAirportFrequencies, getOurAirportRunways } from './ourairports.ts';
import { PLACES_DIR } from './paths.ts';
import { TERRAIN_SOURCE } from './place/elevation.ts';
import { buildFeatures, FEATURE_FILES } from './place/features.ts';
import { buildImage } from './place/ground.ts';
import {
  BUILDER_ID, ftToM, INDEX_SCHEMA, PLACE_SCHEMA, type PlaceDetailZone, type PlaceFile, type PlaceIndex,
  type PlaceLandmark, type PlaceManifest, type PlacePoi, type PlaceRunway, type PlaceSource, type Vec3,
} from './place/manifest.ts';
import {
  defaultDetailZone, findRecipe, regionalDefaultsFor, resolveImageryRings,
  type OnRunway, type PlaceRecipe, type RingOverrides, type RunwayAxes,
} from './place/recipes.ts';
import { geoToLocal, localToGeo, type GeoPoint } from './place/simCore.ts';
import { buildTerrain, TERRAIN_HALF } from './place/terrain.ts';
import { network } from './place/tiles.ts';
import { bakeWorldImagery, resolveWorldImagerySources } from './place/worldImagery.ts';
import { bakeWorldTiles } from './place/worldTerrain.ts';
import { bakeWorldTrees } from './place/worldTrees.ts';

const BUILDER = BUILDER_ID;
const STEPS = ['ground', 'terrain', 'features'] as const;

// --- Arguments ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const flag = (name: string) => {
  const a = args.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  return a === undefined ? undefined : a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
};
const code = args.find((a) => !a.startsWith('--'));
if (!code) {
  console.error('usage: build-place <ICAO> [--source=id] [--offline] [--no-cache] [--clean] [--only=ground,terrain,features] [--world[=km]] [--out=dir]');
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
const doStep = (s: (typeof STEPS)[number]) => (!only || only.includes(s)) && !(s === 'features' && noFeatures);
const placesDir = flag('out') || PLACES_DIR;
const sourceOverride = flag('source')?.trim() || undefined;
const numFlag = (name: string): number | undefined => {
  const v = flag(name);
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const ringOverrides: RingOverrides = {
  pilotHalf: numFlag('pilot-half'),
  nearHalf: numFlag('near-half'),
  farHalf: numFlag('far-half'),
};
const detailRadiusFlag = numFlag('detail-radius');
const detailZoomFlag = numFlag('detail-zoom');

const knownRecipe = findRecipe(code);
const lookupCode = (knownRecipe?.icao ?? code).toUpperCase();

// --- The airport, from the index ---------------------------------------------------------

const db = openIndex();
interface AirportRow {
  site_no: string; id: string; icao: string | null; name: string; state: string | null; country: string | null; lat: number; lon: number;
  elevation_ft: number | null; pattern_altitude_ft: number | null; cycle: string;
  mag_var: number | null; tower_type: string | null; ctaf: string | null;
  windsock: number | null; segmented_circle: number | null; beacon: string | null;
}
const faaAirport = db.prepare(`SELECT site_no, id, icao, name, state, country, lat, lon, elevation_ft, pattern_altitude_ft, cycle,
  mag_var, tower_type, ctaf, windsock, segmented_circle, beacon
  FROM airports WHERE icao = ? OR id = ? ORDER BY (icao = ?) DESC LIMIT 1`)
  .get(lookupCode, lookupCode.replace(/^K/, ''), lookupCode) as unknown as AirportRow | undefined;

const ourAirport = await findAirportByCode(faaAirport?.icao ?? faaAirport?.id ?? lookupCode, db).catch(() => null);
if (!faaAirport && !ourAirport) {
  throw new Error(`${lookupCode} was not found in FAA NASR (data/index.sqlite) or OurAirports`);
}

const airportSourceId = faaAirport ? 'faa-nasr' : 'ourairports';
const airport: AirportRow = faaAirport ?? {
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

const runways: PlaceRunway[] = faaAirport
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

const frequencies = !network.offline && ourAirport ? await getOurAirportFrequencies(ourAirport.ident) : [];
const navaids = !network.offline ? await getNearbyNavaids(airport.lat, airport.lon) : [];

const origin: GeoPoint = knownRecipe?.origin
  ? { lat: knownRecipe.origin.lat, lon: knownRecipe.origin.lon, elevation: knownRecipe.origin.elevation_m }
  : { lat: airport.lat, lon: airport.lon, elevation: ftToM(airport.elevation_ft) ?? 0 };

// --- Geometry in the local frame ---------------------------------------------------------

const mm = (v: number) => Math.round(v * 1000) / 1000;

/** Each runway with both ends located, in the place's axes (ends in the order the id names them). */
const axes: RunwayAxes[] = runways.flatMap((r) => {
  const [a, b] = r.id.split('/').map((id) => r.ends.find((e) => e.id === id));
  if (!a?.lat || !a.lon || !b?.lat || !b.lon) return [];
  const [ax, az] = geoToLocal(origin, a.lat, a.lon), [bx, bz] = geoToLocal(origin, b.lat, b.lon);
  const centre: [number, number] = [(ax + bx) / 2, (az + bz) / 2];
  const heading = Math.atan2(bx - ax, bz - az);
  const sin = Math.sin(heading), cos = Math.cos(heading);
  return [{
    id: r.id, centre, heading, length: Math.hypot(bx - ax, bz - az),
    axes: (x: number, z: number) => {
      const dx = x - centre[0], dz = z - centre[1];
      return { along: dx * sin + dz * cos, across: dx * cos - dz * sin };
    },
  }];
});

const defaultImagery = (srcId: string) => ({
  sourceId: srcId,
  maxZoom: 19,
  rings: [
    { name: 'far', half: 2500, pixels: 2048 },
    { name: 'near', half: 1000, pixels: 2048 },
    { name: 'pilot', half: 300, pixels: 2048, centre: 'pilot' as const },
  ],
});

/** The airport, levelled out to just past its runways' ends. */
const flatten: PlacePoi[] = (() => {
  if (!axes.length) return [];
  const ends = axes.flatMap((r) => [-1, 1].map((s) => [
    r.centre[0] + s * r.length / 2 * Math.sin(r.heading), r.centre[1] + s * r.length / 2 * Math.cos(r.heading),
  ]));
  const xs = ends.map((e) => e[0]), zs = ends.map((e) => e[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const radius = Math.max(...ends.map(([x, z]) => Math.hypot(x - cx, z - cz))) + 100;
  return [{ name: airport.icao ?? airport.id, x: mm(cx), z: mm(cz), radius: mm(radius), flatten: 0, blend: 300 }];
})();

const airportRadiusM = flatten[0]?.radius ?? 700;
const longestRunway = [...axes].sort((a, b) => b.length - a.length)[0];
const regional = regionalDefaultsFor(airport.state, airport.country);
const slugGuess = knownRecipe?.slug ?? (airport.icao ?? airport.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
const prevPath = join(placesDir, slugGuess, 'place.json');
const prevManifest = existsSync(prevPath) ? (JSON.parse(readFileSync(prevPath, 'utf8')) as PlaceManifest) : undefined;

const baseRecipe: PlaceRecipe = knownRecipe ?? (() => {
  if (!longestRunway) throw new Error(`${lookupCode}: no runway with both ends located in FAA NASR or OurAirports`);
  const effectiveSource = sourceOverride ?? prevManifest?.imagery?.rings?.[0]?.sourceId ?? regional?.imagery?.sourceId;
  const startAlong = -Math.max(0, longestRunway.length / 2 - Math.min(120, longestRunway.length * 0.2));
  return {
    icao: airport.icao ?? airport.id,
    slug: slugGuess,
    spawn: {
      runway: longestRunway.id,
      start: { along: Math.round(startAlong), across: 0 },
      pilot: { along: Math.round(startAlong - 15), across: -30, height: 1.7 },
    },
    ...(effectiveSource
      ? {
        imagery: regional?.imagery && effectiveSource === regional.imagery.sourceId
          ? regional.imagery
          : defaultImagery(effectiveSource),
      }
      : {}),
    ...(regional?.features ? { features: regional.features } : {}),
    worldReach_m: 10000,
    vintage: regional?.vintage ?? {},
  };
})();

const withSourceRecipe: PlaceRecipe = sourceOverride
  ? {
    ...baseRecipe,
    imagery: baseRecipe.imagery
      ? { ...baseRecipe.imagery, sourceId: sourceOverride }
      : defaultImagery(sourceOverride),
  }
  : baseRecipe;

const hasManualRings = ringOverrides.pilotHalf !== undefined
  || ringOverrides.nearHalf !== undefined
  || ringOverrides.farHalf !== undefined;

const recipe: PlaceRecipe = withSourceRecipe.imagery
  ? {
    ...withSourceRecipe,
    imagery: {
      ...withSourceRecipe.imagery,
      rings: resolveImageryRings(
        withSourceRecipe.imagery.rings,
        airportRadiusM,
        withSourceRecipe.imagery.maxZoom,
        { autoScale: !knownRecipe, overrides: hasManualRings ? ringOverrides : undefined },
      ),
    },
  }
  : withSourceRecipe;

const spawnRunway = axes.find((r) => r.id === recipe.spawn.runway) ?? longestRunway;
if (!spawnRunway) throw new Error(`${recipe.icao}: no runway ${recipe.spawn.runway} with both ends in the index`);
const onRunway = ({ along, across }: OnRunway, y: number): Vec3 => {
  const { centre, heading } = spawnRunway;
  const sin = Math.sin(heading), cos = Math.cos(heading);
  return [centre[0] + along * sin + across * cos, y, centre[1] + along * cos - across * sin];
};
const start = onRunway(recipe.spawn.start, 0);
const pilot = onRunway(recipe.spawn.pilot, recipe.spawn.pilot.height);

const highResImagery = (recipe.imagery?.maxZoom ?? 14) >= 16;
const detailZones: PlaceDetailZone[] | undefined = (() => {
  const cx = flatten[0]?.x ?? 0;
  const cz = flatten[0]?.z ?? 0;
  const name = airport.icao ?? airport.id;
  if (detailRadiusFlag === 0 || (detailZoomFlag !== undefined && detailZoomFlag <= 13)) return undefined;
  if (detailRadiusFlag !== undefined || detailZoomFlag !== undefined) {
    const def = defaultDetailZone(name, cx, cz, airportRadiusM, highResImagery);
    return [{
      name,
      x: cx,
      z: cz,
      radius_m: Math.round(Math.min(10000, Math.max(500, detailRadiusFlag ?? def.radius_m))),
      maxZoom: Math.min(15, Math.max(14, Math.round(detailZoomFlag ?? def.maxZoom))),
    }];
  }
  if (!clean && prevManifest?.detailZones?.length) return prevManifest.detailZones;
  return [defaultDetailZone(name, cx, cz, airportRadiusM, highResImagery)];
})();

const outDir = join(placesDir, recipe.slug);
const manifestPath = join(outDir, 'place.json');
const previous = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) as PlaceManifest : undefined;
if (clean && existsSync(outDir)) {
  console.log(`Cleaning previous build: ${outDir}`);
  rmSync(outDir, { recursive: true, force: true });
}
mkdirSync(outDir, { recursive: true });
console.log(`${recipe.icao} → ${outDir}${network.offline ? ' (offline)' : ''}${network.noCache ? ' (no-cache)' : ''}${clean ? ' (clean)' : ''}`);

// --- Sources -----------------------------------------------------------------------------

interface SourceRow {
  id: string; name: string; licence: string; credit: string | null; commercial_redistribution: string | null;
  attribution_required: string | null; terms_url: string | null; verification: string | null;
  endpoint: string | null; sample_url: string | null;
}
const sourceRow = (id: string) => db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as unknown as SourceRow | undefined;

// --- Build -------------------------------------------------------------------------------

const ringCentre = (centre?: 'pilot'): [number, number] | undefined =>
  centre === 'pilot' ? [Math.round(pilot[0]), Math.round(pilot[2])] : undefined;

const worldKm = flag('world');
const noWorldImagery = flag('no-world-imagery') !== undefined;
const forceWorldImagery = flag('force-world-imagery') !== undefined;
const noWorldTrees = flag('no-world-trees') !== undefined;
const forceWorldTrees = flag('force-world-trees') !== undefined;
const features = recipe.features?.(axes);
const worldImagerySources = worldKm !== undefined && !noWorldImagery
  ? resolveWorldImagerySources(db, recipe.imagery?.sourceId, { isUs: airport.country === 'US' || !!airport.state })
  : [];
const doWorldTrees = worldKm !== undefined && !noWorldTrees && !noFeatures
  && !!(features?.landCover || features?.landCoverKind === 'esa-worldcover');
const plannedSteps = [
  ...(recipe.imagery && doStep('ground') ? ['Imagery'] : []),
  ...(doStep('terrain') ? ['Terrain'] : []),
  ...(features && doStep('features') ? ['Features'] : []),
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

if (recipe.imagery && doStep('ground')) {
  markStep('Imagery');
  const src = sourceRow(recipe.imagery.sourceId);
  const tiles = src?.sample_url ?? src?.endpoint;
  if (!tiles?.includes('{z}')) throw new Error(`${recipe.imagery.sourceId}: no {z}/{x}/{y} tile URL in the sources table`);
  for (const ring of recipe.imagery.rings) {
    await buildImage(origin, { file: `${ring.name}.jpg`, half: ring.half, pixels: ring.pixels, centre: ringCentre(ring.centre) },
      { cacheKey: recipe.imagery.sourceId, tiles, maxZoom: recipe.imagery.maxZoom }, outDir);
  }
}
if (doStep('terrain')) {
  markStep('Terrain');
  await buildTerrain(origin, flatten, outDir, 'terrain.bin');
}
if (features && doStep('features')) {
  markStep('Features');
  await buildFeatures({ slug: recipe.slug, origin, outDir }, features);
}

if (worldKm !== undefined) {
  markStep('World terrain');
  const radius = worldKm ? Number(worldKm) * 1000 : recipe.worldReach_m;
  await bakeWorldTiles(recipe.slug, origin, radius, flag('world-out') || join(placesDir, 'tiles', 'terrain'), { force: network.noCache });
  if (worldImagerySources.length) {
    markStep('World imagery');
    await bakeWorldImagery(
      recipe.slug,
      origin,
      radius,
      worldImagerySources,
      flag('world-imagery-out') || join(placesDir, 'tiles', 'imagery'),
      { force: forceWorldImagery || network.noCache },
    );
  }
  if (doWorldTrees && features) {
    markStep('World trees');
    await bakeWorldTrees(
      recipe.slug,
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

const imagery = recipe.imagery && recipe.imagery.rings.every((r) => has(`${r.name}.jpg`))
  ? {
    rings: recipe.imagery.rings.map((r) => ({
      name: r.name, file: `${r.name}.jpg`, half_m: r.half, pixels: r.pixels,
      ...(r.centre ? { centre: ringCentre(r.centre) } : {}), sourceId: recipe.imagery!.sourceId,
    })),
    tileJob: null,
  }
  : undefined;
const terrain = has('terrain.bin') ? { file: 'terrain.bin', format: 'FLTR' as const, sourceId: TERRAIN_SOURCE } : undefined;
const featureFiles = features && {
  ...(has(FEATURE_FILES.trees) ? { trees: { file: FEATURE_FILES.trees, sourceId: features.landCoverSourceId } } : {}),
  ...(has(FEATURE_FILES.buildings) && features.footprintsSourceId
    ? { buildings: { file: FEATURE_FILES.buildings, sourceId: features.footprintsSourceId } }
    : {}),
  ...(has(FEATURE_FILES.water) ? { water: { file: FEATURE_FILES.water, sourceId: features.landCoverSourceId } } : {}),
};

const half = TERRAIN_HALF;
const [south, west] = localToGeo(origin, -half, -half);
const [north, east] = localToGeo(origin, half, half);

const landmarks: PlaceLandmark[] = (db.prepare(`SELECT id, name, kind, lat, lon, size_m, source FROM landmarks
  WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY id`).all(south, north, west, east) as unknown as {
  id: string; name: string; kind: string | null; lat: number; lon: number; size_m: number | null; source: string | null;
}[]).map((l) => {
  const [x, z] = geoToLocal(origin, l.lat, l.lon);
  return { id: l.id, name: l.name, kind: l.kind, lat: l.lat, lon: l.lon, x: mm(x), z: mm(z), size_m: l.size_m, sourceId: l.source };
});

const used = [...new Set([
  airportSourceId,
  ...(imagery ? [recipe.imagery!.sourceId] : []),
  ...(terrain ? [TERRAIN_SOURCE] : []),
  ...Object.values(featureFiles ?? {}).map((f) => f.sourceId),
  ...landmarks.flatMap((l) => (l.sourceId ? [l.sourceId] : [])),
])];
const reasons: string[] = [];
const sources: PlaceSource[] = used.map((id) => {
  const row = sourceRow(id);
  if (!row) {
    reasons.push(`${id}: not in the sources table`);
    return { id, licence: 'unknown', credit: null, commercialRedistribution: null, attributionRequired: null, termsUrl: null, vintage: null };
  }
  if (row.commercial_redistribution !== 'yes') reasons.push(`${id}: commercial_redistribution is ${row.commercial_redistribution ?? 'unset'}`);
  if (!row.verification?.startsWith('verified')) reasons.push(`${id}: verification is ${row.verification ?? 'unset'}`);
  return {
    id,
    licence: row.licence,
    credit: row.credit,
    commercialRedistribution: row.commercial_redistribution,
    attributionRequired: row.attribution_required,
    termsUrl: row.terms_url,
    vintage: id === 'faa-nasr' ? airport.cycle : recipe.vintage[id] ?? null,
  };
});

// The credits that must ship with the files.
writeFileSync(join(outDir, 'ATTRIBUTION.txt'), sources.map((s) => {
  const row = sourceRow(s.id);
  return `${s.credit ?? row?.name ?? s.id}\n  Source: ${s.id}${s.vintage ? ` (${s.vintage})` : ''}\n  Licence: ${s.licence}`
    + `\n  Commercial redistribution: ${s.commercialRedistribution ?? 'unknown'}${s.termsUrl ? `\n  Terms: ${s.termsUrl}` : ''}`;
}).join('\n\n') + '\n');

function listFiles(dir: string): PlaceFile[] {
  const out: PlaceFile[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name !== 'place.json') {
        const data = readFileSync(p);
        out.push({ path: relative(dir, p).replace(/\\/g, '/'), bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}
const files = listFiles(outDir);

const sameFiles = !clean && previous && JSON.stringify(previous.files) === JSON.stringify(files) && previous.builder === BUILDER;

const title = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const manifest: PlaceManifest = {
  schema: PLACE_SCHEMA,
  id: `airport:${airport.icao ?? airport.id}`,
  slug: recipe.slug,
  name: recipe.name ?? ourAirport?.name ?? title(airport.name),
  kind: 'airport',
  version: previous ? previous.version + (sameFiles ? 0 : 1) : 1,
  built: sameFiles ? previous.built : new Date().toISOString(),
  builder: BUILDER,
  origin: {
    lat: origin.lat, lon: origin.lon, elevation_m: origin.elevation,
    ...(recipe.origin ? {} : { src: { elevation_ft: airport.elevation_ft ?? undefined } }),
  },
  bounds: { half_m: half, south, west, north, east },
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
  spawn: {
    start: start.map(mm) as Vec3,
    startHeading_deg: mm(spawnRunway.heading * 180 / Math.PI),
    pilot: pilot.map(mm) as Vec3,
  },
  flatten,
  ...(imagery ? { imagery } : {}),
  ...(terrain ? { terrain } : {}),
  ...(featureFiles ? { features: featureFiles } : {}),
  landmarks,
  worldReach_m: recipe.worldReach_m,
  ...(detailZones?.length ? { detailZones } : {}),
  sources,
  release: { shippable: reasons.length === 0, reasons },
  files,
};
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`place.json: version ${manifest.version}, ${files.length} files, `
  + `${manifest.release.shippable ? 'shippable' : `not shippable: ${reasons.join('; ')}`}`);

// --- places/index.json -------------------------------------------------------------------

const index: PlaceIndex = { schema: INDEX_SCHEMA, generated: new Date().toISOString(), places: [] };
for (const d of readdirSync(placesDir, { withFileTypes: true })) {
  const path = join(placesDir, d.name, 'place.json');
  if (!d.isDirectory() || !existsSync(path)) continue;
  const m = JSON.parse(readFileSync(path, 'utf8')) as PlaceManifest;
  index.places.push({
    id: m.id, slug: m.slug, name: m.name, kind: m.kind, lat: m.origin.lat, lon: m.origin.lon, version: m.version,
    path: `${d.name}/place.json`,
    bytes: m.files.reduce((n, f) => n + f.bytes, statSync(path).size),
    shippable: m.release.shippable,
  });
}
index.places.sort((a, b) => (a.id < b.id ? -1 : 1));
writeFileSync(join(placesDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`index.json: ${index.places.length} places`);
