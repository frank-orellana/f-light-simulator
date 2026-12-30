// Buildings, trees and water for a place, from public data:
// - building footprints (polygons) become boxes, a few for one that is not a rectangle
//   (footprints.ts), with heights and roofs guessed from size and place (the data has no heights):
//   buildings.json, the simulator's BuildingRow[];
// - forest in a land-cover raster becomes trees on a jittered grid, kept off the buildings and the
//   streets: trees.bin, the simulator's tree file (core treeFile.ts);
// - OpenStreetMap's streets over the same square become lines: streets.bin (core streetFile.ts);
// - water in it becomes a grid of 5 m cells: water.json, the simulator's WaterGrid.
// Answers are cached in the build cache, so building again downloads nothing.
// Moved here from the simulator's old tools/maps (see git history).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seeAirport, type AirportBuilding, type AirportScan } from './airportRoofs.ts';
import { boxes, joinRoofs, rectangle, rise, separate, type Point } from './footprints.ts';
import { fixSampler, type SceneryFix } from './sceneryFixes.ts';
import sharp from 'sharp';
import { joinTrees, listedBlocker, listedTrees } from './cityTrees.ts';
import { EsaWorldCoverSampler } from './esaWorldCover.ts';
import { elevation, MAX_ZOOM } from './elevation.ts';
import { ForestTypes } from './forestTypes.ts';
import { dryShores } from './lakeShore.ts';
import { fetchNhdWater, USGS_NHD_SOURCE_ID, type NhdPageFetcher } from './usgsNhd.ts';
import {
  buildingCover, clearingCover, encodeStreets, encodeTreeFile, geoToLocal, localToGeo, random, TREE_SPECIES, type BuildingRow, type GeoPoint, type TreeRecord,
  outlineSpans, waterAt, type WaterGrid,
} from './simCore.ts';
import { treesOffWalls } from './steep.ts';
import { cached, mercatorPixel, zoomFor } from './tiles.ts';
import { squareClearings, streetsIn } from './treeClearings.ts';
import { nearWater, waterOutlines, wetOver } from './waterTiles.ts';

/**
 * Trees of one land-cover class: where they grow (0 upland, 1 swamp, 2 scrub), the share of
 * conifers (the rest are broadleaf), the share of grid cells with a tree, and heights (m).
 * Stands are mixed, as real ones are: the class only says what most of the trees are.
 * Each tree is written as kind = shape + 2 x place, shape 0 broadleaf, 1 conifer.
 */
export interface Stand { place: 0 | 1 | 2; conifers: number; density: number; height: [number, number]; /** The forest type map says better how many are conifers, where it knows (forestTypes.ts). */ typed?: true }

export interface FeatureRecipe {
  /** Optional ArcGIS feature layer of footprint polygons, and its sources row. */
  footprints?: string;
  footprintsSourceId?: string;
  /** Land-cover provider: ArcGIS ImageServer (default) or global ESA WorldCover 10 m COG on S3. */
  landCoverKind?: 'arcgis' | 'esa-worldcover';
  /** ArcGIS image service URL (when landCoverKind is 'arcgis'), its sources row, and class rules. */
  landCover?: string;
  landCoverSourceId: string;
  forest: Record<number, Stand>;
  water: number[];
  /** Optional vector water provider tried before land-cover water (falls back to landCoverSourceId on error). */
  waterSource?: 'usgs-nhd' | 'openstreetmap';
  /** Buildings are fetched this far from the origin (square measure), trees this far, water this far. */
  buildingReach: number;
  treeReach: number;
  waterReach: number;
  /** Which buildings are the airport's: inside this test, in metres east and north. */
  airport: (x: number, z: number) => boolean;
  /** The laser scan and the photo that say what those look like; absent: guessed from their size. */
  airportScan?: AirportScan;
  /** Where no trees grow, whatever the land cover says (it can be older than the photos). */
  treeless: (x: number, z: number) => boolean;
}

/**
 * Where a place is built: its cache folder names (slug), its frame and its output folder;
 * pilot, where the pilot stands (x, z in that frame), centres the trees' square (the origin
 * when absent), so a start far from the reference point still has trees round it.
 */
export interface FeatureContext { fixes?: SceneryFix[]; slug: string; origin: GeoPoint; outDir: string; pilot?: [number, number] }

export const FEATURE_FILES = { buildings: 'buildings.json', trees: 'trees.bin', water: 'water.json', streets: 'streets.bin' };
/** The sources row of the streets, and of what keeps trees off them. */
export const STREETS_SOURCE_ID = 'world-openfreemap-roads';
const OSM_WATER_SOURCE_ID = 'world-openfreemap-water';

// --- Buildings -------------------------------------------------------------------------

/** Height and roof from what a building probably is, varied by a seed per building. */
function shape(area: number, airport: boolean, rand: () => number) {
  const pitched = (eave: number, slope: number) => ({ eave, roof: { slope, highest: Infinity } });
  if (airport) {
    if (area > 300) return { kind: 'hangar' as const, ...pitched(5.5 + rand() * 2, 0.22) };
    return { kind: 'building' as const, ...pitched(3.5 + rand(), 0.5) };
  }
  if (area < 60) return { kind: 'house' as const, ...pitched(2.6, 0.6) }; // sheds, garages
  if (area < 350) return { kind: 'house' as const, ...pitched(rand() < 0.5 ? 3.2 : 5.8, 0.55 + rand() * 0.25) };
  if (area < 1500) {
    return rand() < 0.5
      ? { kind: 'building' as const, eave: 6 + rand() * 3 }
      : { kind: 'building' as const, ...pitched(5 + rand() * 2, 0.3) };
  }
  return { kind: 'building' as const, eave: 8 + rand() * 6 }; // apartments, shops: flat
}

/** A place's name in the build cache, for what is asked for by its centre: another copy of the repo may have the centre elsewhere. */
const cacheName = ({ slug, origin }: FeatureContext) => `${slug}@${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}`;
const round = (v: number, places = 1) => Number(v.toFixed(places));

async function buildings(ctx: FeatureContext, s: FeatureRecipe) {
  const { origin } = ctx;
  const hidden = fixSampler(ctx.fixes ?? [], 'noBuildings', 'hideOne'), hiddenOne = fixSampler(ctx.fixes ?? [], 'hideOne');
  const seen = new Set<number>();
  const found: (AirportBuilding & { airport: boolean })[] = [];
  const CELL = 500;
  for (let cz = -s.buildingReach; cz < s.buildingReach; cz += CELL) {
    for (let cx = -s.buildingReach; cx < s.buildingReach; cx += CELL) {
      const [south, west] = localToGeo(origin, cx, cz);
      const [north, east] = localToGeo(origin, cx + CELL, cz + CELL);
      for (let offset = 0; ; offset += 2000) {
        const url = `${s.footprints}/query?where=1%3D1&geometry=${west},${south},${east},${north}`
          + '&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects'
          + `&outFields=OBJECTID&returnGeometry=true&outSR=4326&resultOffset=${offset}&resultRecordCount=2000&f=geojson`;
        const json = JSON.parse((await cached(`footprints/${cacheName(ctx)}/${cx}_${cz}_${offset}.json`, url)).toString());
        for (const f of json.features ?? []) {
          const id = f.properties.OBJECTID as number;
          if (seen.has(id)) continue;
          seen.add(id);
          const rings: number[][][] = f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat();
          const points = rings[0].map(([lon, lat]) => geoToLocal(origin, lat, lon));
          if (points.length < 3) continue;
          const r = rectangle(points);
          if (r.width < 2 || r.length < 2) continue;
          if (Math.max(Math.abs(r.x), Math.abs(r.z)) > s.buildingReach) continue;
          if (hidden(round(r.x), round(r.z))) continue;
          const airport = s.airport(r.x, r.z), { kind, ...height } = shape(r.width * r.length, airport, random(id));
          found.push({ id, airport, kind, measured: false, parts: boxes(points).map((box) => ({ ...box, ...height })) });
        }
        if (!json.properties?.exceededTransferLimit && (json.features?.length ?? 0) < 2000) break;
      }
    }
  }
  separate(found);
  if (s.airportScan) await seeAirport(origin, s.airportScan, found.filter((b) => b.airport && b.parts.length));
  const rows = found.flatMap((b) => {
    joinRoofs(b);
    const own = b.parts.map((p, i): BuildingRow => {
      const row = [round(p.x), round(p.z), round(p.width), round(p.length), round(p.heading, 3),
        round(p.eave), p.roof ? round(p.eave + rise(p)) : 0, b.kind] as const;
      const look = b.look && { ...(p.roof?.shape && { roof: p.roof.shape }), ...b.look };
      return look ? [...row, i ? 1 : 0, look] : i ? [...row, 1] : [...row];
    });
    return own.some(([x, z]) => hiddenOne(x, z)) ? [] : own; // one part picked is the whole building
  });
  mkdirSync(ctx.outDir, { recursive: true });
  writeFileSync(join(ctx.outDir, FEATURE_FILES.buildings), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
  const counts: Record<string, number> = {};
  for (const r of rows) if (!r[8]) counts[r[7]] = (counts[r[7]] ?? 0) + 1;
  console.log(`${ctx.slug}: ${rows.filter((r) => !r[8]).length} buildings in ${rows.length} boxes`, counts);
  return rows;
}

// --- Trees -----------------------------------------------------------------------------

/**
 * Land-cover classes over (at least) the square of side 2 x reach, size pixels a side, north
 * up, with the extent they cover: the service widens the box to square pixels in degrees.
 */
async function landCover(ctx: FeatureContext, s: FeatureRecipe, reach: number, size = 2 * reach, [cx, cz]: Point = [0, 0]) {
  const { origin } = ctx;
  const [south, west] = localToGeo(origin, cx - reach, cz - reach);
  const [north, east] = localToGeo(origin, cx + reach, cz + reach);
  const url = `${s.landCover}/exportImage?bbox=${west},${south},${east},${north}&bboxSR=4326&imageSR=4326`
    + `&size=${size},${size}&format=tiff&pixelType=U8&interpolation=RSP_NearestNeighbor&compression=None`;
  const key = `landcover/${cacheName(ctx)}_${reach}_${size}${cx || cz ? `_${Math.round(cx)}_${Math.round(cz)}` : ''}`;
  const tiff = await cached(`${key}.tif`, `${url}&f=image`);
  const { extent } = JSON.parse((await cached(`${key}.json`, `${url}&f=json`)).toString());
  // Tiles with no data at all (the open sea) come back broken: read them as 0.
  const { data, info } = await sharp(tiff, { failOn: 'none' }).raw().toBuffer({ resolveWithObject: true });
  return { data, info, south: extent.ymin, west: extent.xmin, north: extent.ymax, east: extent.xmax };
}

/** The land-cover class at x, z (metres east and north of the origin); 0 outside. */
function classes(origin: GeoPoint, cover: Awaited<ReturnType<typeof landCover>>) {
  const { width, height, channels } = cover.info;
  return (x: number, z: number) => {
    const [lat, lon] = localToGeo(origin, x, z);
    const i = Math.floor((lon - cover.west) / (cover.east - cover.west) * width);
    const j = Math.floor((cover.north - lat) / (cover.north - cover.south) * height);
    if (i < 0 || j < 0 || i >= width || j >= height) return 0;
    return cover.data[(j * width + i) * channels];
  };
}

/** Returns a synchronous land-cover class sampler in local metres (x east, z north), reach around centre. */
async function classSampler(
  ctx: FeatureContext,
  s: FeatureRecipe,
  reach: number,
  size: number,
  esa?: EsaWorldCoverSampler,
  [cx, cz]: Point = [0, 0],
): Promise<(x: number, z: number) => number> {
  const { origin } = ctx;
  if (s.landCoverKind === 'esa-worldcover') {
    const sampler = esa ?? new EsaWorldCoverSampler();
    const [south, west] = localToGeo(origin, cx - reach, cz - reach);
    const [north, east] = localToGeo(origin, cx + reach, cz + reach);
    await sampler.preloadBBox(south, west, north, east);
    return (x: number, z: number) => {
      const [lat, lon] = localToGeo(origin, x, z);
      return sampler.sample(lat, lon);
    };
  }
  return classes(origin, await landCover(ctx, s, reach, size, [cx, cz]));
}

/** The most pixels a side asked of a land-cover image server: ArcGIS image services often send no more than about 4,000. */
const LAND_COVER_PX = 4000;

/** The tree file's tiles, m: the near ring's (TREES.md, Step 4). */
const TREE_TILE = 125;

/** What decides where trees grow: the land-cover recipe, and the class and buildings there. */
export interface TreeGround {
  forest: FeatureRecipe['forest'];
  treeless: FeatureRecipe['treeless'];
  classAt: (x: number, z: number) => number;
  onBuilding: (x: number, z: number) => boolean;
  /** The share of conifers where a stand is `typed`; undefined: not known. */
  conifersAt?: (x: number, z: number) => number | undefined;
  /** What the map says besides: streets, and the buildings the place's own footprints lack. */
  cleared?: (x: number, z: number) => boolean;
}

/** Between two trees of the grid, m. */
const SPACING = 9;
/** The inner square's half side, m: planted from one random sequence, row by row. */
const INNER_REACH = 1000;

/**
 * The trees in the square reach around centre (x, z in the place's frame): a jittered grid, a
 * tree in a cell where the cell's point is in a stand, as dense as it is. The same ground and
 * square give the same trees. Reaching farther only adds trees, and less far only leaves some out: races
 * are laid out and starts looked for among them, so the others must stay. Beyond INNER_REACH, each cell has its own randomness.
 */
export function plantTreeRecords(ground: TreeGround, reach: number, [cx, cz]: Point = [0, 0]): TreeRecord[] {
  const { forest, treeless, classAt, onBuilding, conifersAt, cleared } = ground;
  const out: TreeRecord[] = [];
  const plant = (x: number, z: number, rand: () => number, seedRand: () => number) => {
    const tx = x + rand() * SPACING, tz = z + rand() * SPACING, here = rand(), conifer = rand(), size = rand();
    const look = seedRand(); // drawn for every cell, tree or not: one tree fewer must not change how all after it look
    if (Math.abs(tx - cx) > reach + SPACING || Math.abs(tz - cz) > reach + SPACING) return; // the grid's last cells go past it
    const stand = forest[classAt(tx, tz)];
    if (!stand || here >= stand.density || treeless(tx, tz) || onBuilding(tx, tz) || cleared?.(tx, tz)) return;
    const [low, high] = stand.height;
    const tall = low + (high - low) * Math.sqrt(size); // more tall trees than short ones
    const species = (conifer < ((stand.typed && conifersAt?.(tx, tz)) ?? stand.conifers) ? 1 : 0) + 2 * stand.place;
    out.push({ x: tx, z: tz, height: tall, species, seed: Math.floor(look * 256) });
  };
  const inner = INNER_REACH, cells = Math.ceil(2 * inner / SPACING);
  const rand = random(17);
  // Each tree's own random choices, from a sequence of their own so they do not move the trees.
  const seedRand = random(31);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) plant(cx - inner + i * SPACING, cz - inner + j * SPACING, rand, seedRand);
  // The same grid, on out to reach.
  const first = -Math.floor((reach - inner) / SPACING), last = Math.ceil((reach + inner) / SPACING);
  for (let j = first; j < last; j++) {
    for (let i = first; i < last; i++) {
      if (i >= 0 && i < cells && j >= 0 && j < cells) continue;
      const own = random(Math.imul(i, 73856093) ^ Math.imul(j, 19349663));
      plant(cx - inner + i * SPACING, cz - inner + j * SPACING, own, own);
    }
  }
  return out;
}

export function treeGround(s: FeatureRecipe, source: TreeGround['classAt'], onBuilding: TreeGround['onBuilding'], fixes: SceneryFix[] = []): TreeGround {
  if (!fixes.length) return { forest: s.forest, treeless: s.treeless, classAt: source, onBuilding };
  const water = fixSampler(fixes, 'water', 'dry');
  const trees = fixSampler(fixes, 'treesHere', 'noTrees');
  const upland = Number(Object.keys(s.forest).find(k => s.forest[Number(k)].place === 0));
  return {
    forest: s.forest, onBuilding,
    classAt(x, z) {
      if (water(x, z) === 'water') return -1;
      const edit = trees(x, z);
      return edit === 'treesHere' ? upland : edit === 'noTrees' ? -1 : source(x, z);
    },
    treeless: (x, z) => s.treeless(x, z) && trees(x, z) !== 'treesHere',
  };
}

/** Whether the forest type map has a say in its trees. */
export const typesForest = (s: Pick<FeatureRecipe, 'forest'>) => Object.values(s.forest).some((stand) => stand.typed);

/** The trees, off the streets and off the water that is drawn: the map's own as far as it goes, which may come from other data, then the world's. */
async function trees(ctx: FeatureContext, s: FeatureRecipe, water: WaterGrid, esa?: EsaWorldCoverSampler, built: readonly BuildingRow[] = []) {
  const centre: Point = ctx.pilot ?? [0, 0];
  // A metre a pixel, up to LAND_COVER_PX: 1.25 m at 2.5 km, still finer than the 9 m between trees.
  const classAt = await classSampler(ctx, s, s.treeReach, Math.min(2 * s.treeReach, LAND_COVER_PX), esa, centre);
  // Land cover is coarse (10 m pixels), so it can put a tree inside a building: keep them 1.5 m off the walls.
  const onBuilding = buildingCover(built, 1.5);
  const square = { x: centre[0], z: centre[1], half: s.treeReach }, tiles = await squareClearings(ctx.origin, square);
  let conifersAt: TreeGround['conifersAt'];
  if (typesForest(s)) {
    const types = new ForestTypes(), [south, west] = localToGeo(ctx.origin, centre[0] - s.treeReach, centre[1] - s.treeReach);
    await types.preloadBBox(south, west, ...localToGeo(ctx.origin, centre[0] + s.treeReach, centre[1] + s.treeReach));
    conifersAt = (x, z) => types.conifersAt(...localToGeo(ctx.origin, x, z));
  }
  const inClearing = clearingCover(ctx.origin, tiles);
  const beyond = await wetOver(ctx.origin, square);
  const wet = (x: number, z: number) => (Math.max(Math.abs(x), Math.abs(z)) < water.reach ? waterAt(water, x, z) : beyond(x, z));
  const ground: TreeGround = { ...treeGround(s, classAt, onBuilding, ctx.fixes), conifersAt, cleared: (x, z) => inClearing(x, z) || nearWater(wet, x, z) };
  // A city's own list, where it has one. An edit of the map says -1 where no tree is to stand.
  const { trees: listed, sources } = await listedTrees(tiles.map(({ tile }) => tile), (lat, lon) => geoToLocal(ctx.origin, lat, lon));
  const inListedClearing = clearingCover(ctx.origin, tiles, listedBlocker);
  const blocked = (x: number, z: number) => Math.max(Math.abs(x - centre[0]), Math.abs(z - centre[1])) > s.treeReach || ground.treeless(x, z) || ground.classAt(x, z) === -1
    || onBuilding(x, z) || inListedClearing(x, z) || nearWater(wet, x, z);
  const joined = joinTrees(plantTreeRecords(ground, s.treeReach, centre), (t) => [t.x, t.z], listed, SPACING, blocked);
  const all = [...joined.made, ...joined.listed.map(({ kind, ...t }): TreeRecord => ({ ...t, species: kind }))];
  const out = await treesOffWalls(ctx.origin, all, (t) => [t.x, t.z]);
  mkdirSync(ctx.outDir, { recursive: true });
  // Offsets in the file are counted from the square's centre, so they fit however far off the pilot stands.
  const file = encodeTreeFile({ origin: { x: centre[0], z: centre[1] }, tileSize: TREE_TILE, species: [...TREE_SPECIES], trees: out });
  writeFileSync(join(ctx.outDir, FEATURE_FILES.trees), file);
  console.log(`${ctx.slug}: ${out.length} trees, ${(file.byteLength / 1024).toFixed(0)} KB`);
  const streets = streetsIn(ctx.origin, tiles, square), lines = encodeStreets({ x: centre[0], z: centre[1] }, streets);
  writeFileSync(join(ctx.outDir, FEATURE_FILES.streets), lines);
  console.log(`${ctx.slug}: ${streets.length} streets, ${(lines.byteLength / 1024).toFixed(0)} KB`);
  return sources;
}

// --- Water -----------------------------------------------------------------------------

/** Beside a runway the world's land cover reads dark asphalt as water, so a patch smaller than this, m², is none. */
const MIN_AIRPORT_WATER = 50_000;

/** Clears every patch of wet cells (n by n, joined by their sides) that is suspect and smaller than minCells. */
export function dropSmallPatches(wet: Uint8Array, n: number, minCells: number, suspect: (i: number, j: number) => boolean) {
  const seen = new Uint8Array(wet.length);
  for (let start = 0; start < wet.length; start++) {
    if (!wet[start] || seen[start]) continue;
    const patch = [start];
    seen[start] = 1;
    let near = false;
    for (let k = 0; k < patch.length; k++) {
      const at = patch[k], i = at % n, j = (at - i) / n;
      near ||= suspect(i, j);
      for (const next of [i > 0 ? at - 1 : -1, i < n - 1 ? at + 1 : -1, at - n, at + n]) {
        if (wet[next] && !seen[next]) { seen[next] = 1; patch.push(next); }
      }
    }
    if (near && patch.length < minCells) for (const at of patch) wet[at] = 0;
  }
}

/** The water's cells, m. */
const WATER_CELL = 5;
/** Water over the whole flying area: rows of 5 m cells from the south, as runs of columns. groundAt: the ground's height, m, for the lakes' dry shores. */
export async function buildWater(
  ctx: FeatureContext,
  s: FeatureRecipe,
  esa?: EsaWorldCoverSampler,
  fetchNhd?: NhdPageFetcher,
  groundAt?: (x: number, z: number) => Promise<number>,
): Promise<{ waterSourceId: string; water: WaterGrid }> {
  const CELL = WATER_CELL, reach = s.waterReach, n = 2 * reach / CELL;
  const middle = (i: number) => -reach + (i + 0.5) * CELL;
  let wet: Uint8Array = new Uint8Array(n * n);
  let waterSourceId = s.landCoverSourceId;
  let usedNhd = false, outlines: number[][] | undefined;

  if (s.waterSource === 'usgs-nhd') {
    try {
      const nhd = await fetchNhdWater(cacheName(ctx), ctx.origin, reach, CELL, fetchNhd);
      wet = nhd.wet;
      waterSourceId = USGS_NHD_SOURCE_ID;
      usedNhd = true;
      const dried = groundAt ? await dryShores(wet, n, (i, j) => groundAt(middle(i), middle(j))) : 0;
      if (dried) console.log(`${ctx.slug}: ${(dried * CELL * CELL / 1e6).toFixed(2)} km² of the lakes' outlines are dry`);
      // NHD covers surveyed inland/estuarine water; keep open sea (class 0) from land cover on coasts.
      if (s.water.includes(0)) {
        try {
          const classAt = await classSampler(ctx, s, reach, 2000, esa);
          for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
            if (classAt(middle(i), middle(j)) === 0) wet[j * n + i] = 1;
          }
        } catch (err) {
          console.warn(`${ctx.slug}: coastal sea check skipped (${err instanceof Error ? err.message : String(err)})`);
        }
      }
      console.log(`${ctx.slug}: USGS NHD water (${nhd.polygons} polygons)`);
    } catch (err) {
      console.warn(
        `${ctx.slug}: USGS NHD water failed (${err instanceof Error ? err.message : String(err)}); falling back to ${s.landCoverSourceId}`,
      );
    }
  }

  if (s.waterSource === 'openstreetmap') {
    outlines = await waterOutlines(ctx.origin, reach);
    waterSourceId = OSM_WATER_SOURCE_ID;
    const cell = (x: number) => Math.min(n, Math.max(0, Math.ceil((x + reach) / CELL - 0.5)));
    outlineSpans(outlines, middle(0), CELL, n, (j, from, to) => wet.fill(1, j * n + cell(from), j * n + cell(to)));
  } else if (!usedNhd) {
    const classAt = await classSampler(ctx, s, reach, 2000, esa);
    const classes = new Set(s.water);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (classes.has(classAt(middle(i), middle(j)))) wet[j * n + i] = 1;
    if (esa) dropSmallPatches(wet, n, MIN_AIRPORT_WATER / CELL ** 2, (i, j) => s.airport(middle(i), middle(j)));
  }

  // Explicit water survives the airport noise filter, even for a single wet cell.
  if (ctx.fixes?.some(f => f.kind === 'water' || f.kind === 'dry')) {
    const sample = fixSampler(ctx.fixes, 'water', 'dry');
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const kind = sample(middle(i), middle(j));
      if (kind) wet[j * n + i] = kind === 'water' ? 1 : 0;
    }
  }
  const rows: number[][] = [];
  let cells = 0;
  for (let j = 0; j < n; j++) {
    const runs: number[] = [];
    let from = -1;
    for (let i = 0; i <= n; i++) {
      const isWet = i < n && wet[j * n + i] === 1;
      if (isWet && from < 0) from = i;
      if (!isWet && from >= 0) { runs.push(from, i); cells += i - from; from = -1; }
    }
    rows.push(runs);
  }
  const water: WaterGrid = { cell: CELL, reach, rows, ...(outlines && { outlines }) };
  mkdirSync(ctx.outDir, { recursive: true });
  writeFileSync(join(ctx.outDir, FEATURE_FILES.water), JSON.stringify(water) + '\n');
  console.log(`${ctx.slug}: water (${waterSourceId}) ${(cells * CELL * CELL / 1e6).toFixed(2)} km², ${(JSON.stringify(water).length / 1024).toFixed(0)} KB`);
  return { waterSourceId, water };
}

/** Writes buildings.json (when footprints configured), trees.bin, streets.bin and water.json into ctx.outDir. */
export async function buildFeatures(ctx: FeatureContext, s: FeatureRecipe) {
  const built = s.footprints ? await buildings(ctx, s) : [];
  const esa = s.landCoverKind === 'esa-worldcover' ? new EsaWorldCoverSampler() : undefined;
  const zoom = zoomFor(ctx.origin.lat, WATER_CELL, MAX_ZOOM);
  const { waterSourceId, water } = await buildWater(ctx, s, esa, undefined, (x, z) => elevation(zoom, ...mercatorPixel(...localToGeo(ctx.origin, x, z), zoom), false));
  return { waterSourceId, treeSourceIds: await trees(ctx, s, water, esa, built) };
}
