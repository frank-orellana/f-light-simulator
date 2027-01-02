// Global buildings streamed on the shared Web Mercator z14 grid (core worldBuildings.ts, baked
// on demand by geodata -> tiles/buildings/14/x/y.bin in FLWB v2 format).
//
// Each z14 tile (~1.8 km square) is a mesh a cell (CELLS, houses.ts),
// positioned at the tile's centre (float32-safe under floating origin). Walls omit their hidden top face so roofs never z-fight at long view distances.
// Buildings inside a built POI's own buildings.json reach or overlapping runways/aprons are skipped
// so there is zero overlap.
//
// Where a city's own model is open (core cityModels.ts, tiles/city), its buildings (cityModels.ts)
// stand in place of the map's, a place's own buildings included: field.ts leaves those to this layer.
// Its tall ones may come with the place (FieldMap.skyline): they stand there until the tile has streamed in, or for good
// without a connection.
import { STREAMED_REACH } from '@f-light/core/startTiles';
import { tilesKept } from '@f-light/core/device';
import { CitySolids, restsOf, standsAt } from '@f-light/core/citySolids';
import { cityOf, CITY_MODELS_VERSION, decodingCityTile, fitBridges, isCityTile, isScanned, type CityTile } from '@f-light/core/cityModels';
import { cityMeshes, type CityMeshes } from './cityModels';
import { paintOf } from './buildingPaint';
import { concreteCloseUp } from './concrete';
import { lotAt, wallLot } from './facades';
import { Houses, houseMaterial } from './houses';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { isBuildingKind } from '@f-light/core/buildings';
import { heightAt, type FieldMap, type Structure } from '@f-light/core/map';
import type { SceneryDetail } from '@f-light/core/settings';
import { terrainReach } from '@f-light/core/terrain';
import { tileIn } from '@f-light/core/tilePacks';
import { inMouth } from '@f-light/core/tunnels';
import { tileName, tileRect, type TileKey } from '@f-light/core/worldTiles';
import {
  decodeWorldBuildings, WORLD_BUILDING_ZOOM, WORLD_BUILDINGS_VERSION, worldBuildingTilesAround, type WorldBuilding,
} from '@f-light/core/worldBuildings';
import { seenRun } from './awayWalls';
import { createBatch } from './batch';
import { createPool } from './pool';
import { memoryRoom } from '../platform/device';
import { Footing, type BuildQueue } from './buildQueue';
import { receiveShade } from './sceneryShade';
import { standInFor } from './standIns';
import { fetchSkyline, fetchTileFile, groundUnder, isDue, later, onPaving, pavingOf, type Asked, type Clearance } from './worldFiles';

/** Seconds between checking wanted building tiles around the camera. */
const EVERY = 0.5;
/** ms a frame for that. */
const SHARE = 0.3;
/** Maximum cached z14 building tiles, fewer with little memory (core tilesKept), before least-recently-used tiles are evicted. */
const KEEP = 40;
const ROOM = memoryRoom();
/** No buildings this near paving: past a runway's ends, beside it, round the rest (m). */
const CLEAR: Clearance = { ends: 50, sides: 20, other: 10 };
/** Foundation depth below ground (m) so buildings on sloped terrain never float. */
const FOUNDATION = 1.2;

/** reach: how far buildings are drawn; skyline: a city's largest, the tall, the bridges and those this long; itself, detail: a city's models as they are, not simpler, and their small parts (m); dense: itself, for a part of one with very many triangles; minArea: no smaller ones (m²). */
const PRESET: Record<SceneryDetail, { reach: number; skyline: number; long: number; minArea: number; itself: number; detail: number; dense?: number }> = {
  low: { reach: STREAMED_REACH.buildings.low, skyline: STREAMED_REACH.skyline.low, long: 250, minArea: 60, itself: 500, detail: 0 },
  medium: { reach: STREAMED_REACH.buildings.medium, skyline: STREAMED_REACH.skyline.medium, long: 200, minArea: 30, itself: 950, detail: 400 },
  high: { reach: STREAMED_REACH.buildings.high, skyline: STREAMED_REACH.skyline.high, long: 110, minArea: 0, itself: 1400, detail: 600, dense: 950 },
  ultra: { reach: STREAMED_REACH.buildings.ultra, skyline: STREAMED_REACH.skyline.ultra, long: 110, minArea: 0, itself: 3500, detail: 1350 },
};

/**
 * A tile's buildings in this many cells each way, built and drawn on their own: on a phone, a dense
 * city's whole tiles (1.8 km) were twice the picture's triangles. near: all of a cell's buildings are
 * drawn within it (m); past it those of at least `large` m² of ground, and past the reach the towers.
 */
const CELLS: Record<SceneryDetail, { each: number; near: number; large: number }> = {
  low: { each: 3, near: 350, large: 300 },
  medium: { each: 3, near: Infinity, large: 0 }, // every house, as Frank asked: thinned on Low only
  high: { each: 5, near: Infinity, large: 0 },
  ultra: { each: 5, near: Infinity, large: 0 },
};
/** So many buildings are worked out at a time (buildQueue.ts Job). */
const STEP = 16;
/** As tall as this (m), a building is a tower. */
const TOWER = 35;

interface Cell {
  mesh: Mesh;
  /** Its middle, and how far its buildings reach from there (m). */
  x: number; z: number; around: number;
  /** Of the mesh's indices, the towers', and those with the large ones: they come first. */
  towers: number; large: number; all: number;
}

// Uniform membrane/gravel shade for flat roofs so overlapping same-height wings (e.g. airport
// terminals and commercial blocks in OSM) share identical shading and never z-fight at distance.
const FLAT_ROOF_COL = [0.35, 0.36, 0.38] as const;

/** The place's own have the looks its file gives them, and their colours by where they stand (facades.ts, lotAt). */
type Built = WorldBuilding & Pick<Structure, 'roof' | 'doors' | 'walls' | 'cover'> & { lot?: number };

/** A part to be built: where it stands, and its building's number, ground covered and height (buildTileMeshes). */
interface Planned { b: Built; isOwn: boolean; x: number; z: number; n: number; area: number; tall: number }

/** The name of what is solid of a tile's nth cell: what is drawn is what one can fly into. */
const solids = (tile: TileKey, n: number) => `buildings ${tileName(tile)}/${n}`;

/** Built again where the ground has moved more than this, m. */
const MOVED = 0.05;

interface TileEntry extends Asked {
  tile: TileKey;
  status: 'loading' | 'ready' | 'missing';
  buildings?: WorldBuilding[];
  city?: CityTile;
  cityMeshes?: CityMeshes;
  cells: (Cell | undefined)[];
  /** Those of before, in sight and solid until all the new ones are built. */
  before?: (Cell | undefined)[];
  builtScenery?: SceneryDetail;
  footing?: Footing;
  used: number;
}


export function createWorldBuildings(scene: Scene, builds: BuildQueue) {
  const material = houseMaterial(new StandardMaterial('worldBuildings', scene));
  material.diffuseColor = Color3.White();
  material.specularColor = Color3.Black();
  receiveShade(material, true);
  const concrete = concreteCloseUp(material);
  material.freeze();
  for (const shadows of [true, false]) standInFor(scene, material, { colours: true, shadows });
  const batch = createBatch('worldBuildings', scene), pool = createPool(scene);

  const loaded = new Map<string, TileEntry>();
  let map: FieldMap | undefined;
  /** The place's own tall buildings of the city, by tile. */
  let skyline: ReturnType<typeof fetchSkyline> | undefined;
  let paving: Structure[] = [];
  let terrainSkip = 0;
  let buildingSkip = 0;
  let scenery: SceneryDetail = 'high';
  let enabled = true;
  let wait = 0;
  let clock = 0;
  /** Another number whenever what casts changes (sceneryShade.ts). */
  let version = 0;

  function dropCells(entry: TileEntry, cells: TileEntry['before']) {
    if (!cells?.length) return;
    version++;
    for (const c of cells) c?.mesh.dispose(false, false); // keep shared material
    cells.forEach((_, i) => map?.world?.setSolids(solids(entry.tile, i), []));
  }

  function clearMeshes(entry: TileEntry) {
    dropCells(entry, entry.cells);
    dropCells(entry, entry.before);
    entry.cells = [];
    entry.before = undefined;
    entry.builtScenery = undefined;
    entry.footing = undefined;
  }

  function clearCity(entry: TileEntry) {
    if (entry.cityMeshes) version++;
    entry.cityMeshes?.dispose();
    entry.cityMeshes = undefined;
  }

  let eyeX = 0, eyeZ = 0;
  /** The tiles within reach, by name; the others there are only for the skyline. */
  let nearBy = new Set<string>();
  function show(entry: TileEntry, on: boolean) {
    const { reach } = PRESET[scenery], { near } = CELLS[scenery], within = nearBy.has(tileName(entry.tile));
    for (const c of entry.before ?? entry.cells) {
      if (!c) continue;
      const away = Math.max(0, Math.hypot(c.x - eyeX, c.z - eyeZ) - c.around), { all } = c;
      const drawn = away < near ? all : away < reach ? c.large : c.towers;
      if (drawn) c.mesh.subMeshes[0].indexCount = drawn;
      c.mesh.setEnabled(on && drawn > 0 && within);
    }
    if (on) entry.cityMeshes?.show(eyeX, eyeZ, PRESET[scenery]);
    else entry.cityMeshes?.hide();
  }

  function buildTileMeshes(entry: TileEntry) {
    if (!map?.origin || !entry.buildings) return;
    if (!groundUnder(map, terrainSkip, entry.tile)) return;
    // What is in sight stays until all of the new is there; of what was being built since, nothing was seen yet.
    const before = entry.before ?? entry.cells;
    if (entry.before) for (const c of entry.cells) c?.mesh.dispose(false, false);
    entry.before = before.some((c) => c) ? before : undefined;

    const { minArea } = PRESET[scenery];
    const r = tileRect(map.origin, entry.tile);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const width = r.x1 - r.x0, depth = r.z1 - r.z0;
    const seedBase = entry.tile.x * 53 + entry.tile.y * 131;

    const { each, large } = CELLS[scenery];
    /** What is to be built, by cell; a building's parts in its first one's. */
    const cells = Array.from({ length: each * each }, () => ({ towers: [] as Planned[], large: [] as Planned[], small: [] as Planned[] }));
    let into = cells[0].small;
    let n = 0, area = 0, tall = 0; // the building's number, which its colours go by, the ground all its parts cover and the highest's height
    /** Whether the city's own model has this one: a good part of its ground is built on there. */
    const inCity = (b: WorldBuilding) => !!entry.city && standsAt(entry.city.cover, b.u, b.v, b.width, b.length, b.heading, width, depth);
    const partial = isScanned(entry.tile);
    /** Whether the building that starts at `i` goes whole: the model may lack a strip of it, which would stand there by itself. */
    let gone = false;
    const own = ownIn(entry.tile), all: Built[] = [...own, ...entry.buildings];
    for (let i = 0; i < all.length; i++) {
      const b = all[i], isOwn = i < own.length;
      if (!b.joined) {
        n = b.lot ?? seedBase + i;
        area = b.width * b.length;
        tall = b.eave;
        let there = inCity(b) ? area : 0;
        for (let j = i + 1; all[j]?.joined; j++) {
          const part = all[j].width * all[j].length;
          area += part;
          tall = Math.max(tall, all[j].eave);
          if (inCity(all[j])) there += part;
        }
        gone = there > 0.4 * area;
        const at = (share: number) => Math.max(0, Math.min(each - 1, Math.floor(share * each)));
        const cell = cells[at(b.v) * each + at(b.u)];
        into = tall >= TOWER ? cell.towers : area >= large ? cell.large : cell.small;
      }
      if (area < minArea && !isOwn) continue;
      // Of a building that goes, what the model leaves bare stays.
      const city = entry.city, bare = city && (gone || inCity(b)) ? (partial && !isOwn ? restsOf(city.cover, b, width, depth) : []) : [b];
      for (const part of bare) {
        const x = r.x0 + part.u * width;
        const z = r.z0 + part.v * depth;
        // Skip buildings already provided by the POI's own buildings.json or overlapping paving.
        if (!isOwn && buildingSkip > 0 && Math.abs(x) < buildingSkip && Math.abs(z) < buildingSkip) continue;
        if (!isOwn && paving.length && onPaving(paving, x, z, CLEAR)) continue;
        if (map.world && inMouth(map.world.bores, x, z)) continue;

        into.push({ b: part, isOwn, x, z, n, area, tall });
      }
    }

    const forMap = map, footing = new Footing(map.world?.chunksIn(r) ?? [], (x, z) => heightAt(forMap, x, z));
    const build = ({ b, isOwn, x, z, n, area, tall }: Planned, houses: Houses, boxes: Structure[]) => {
      if (!map) return;
      const ground = footing.heightAt(x, z);
      const pitched = b.ridge > b.eave + 0.2;
      // The map's own are solid by themselves.
      if (!isOwn) boxes.push({ kind: b.kind, x, z, heading: b.heading, width: b.width, length: b.length, bottom: ground - FOUNDATION, top: ground + b.eave, ridge: pitched ? ground + b.ridge : undefined, surface: 'concrete' });
      houses.add({
        x, z, heading: b.heading, width: b.width, length: b.length, foot: ground - FOUNDATION, ground, top: ground + b.eave,
        ridge: pitched ? ground + b.ridge : undefined, eave: 0.35, shape: b.roof, doors: b.doors,
        ...paintOf({ kind: b.kind, tall, area, flat: !pitched, walls: b.walls, cover: b.cover, doors: b.doors }, n, wallLot(n, tall), FLAT_ROOF_COL),
      });
    };

    entry.builtScenery = scenery;
    entry.footing = footing;

    const name = tileName(entry.tile);
    const mine = entry.cells = cells.map((): Cell | undefined => undefined), solid: Structure[][] = [];
    const buildAll = function* (list: readonly Planned[], houses: Houses, boxes: Structure[]) {
      for (let i = 0; i < list.length; i++) {
        if (i % STEP === STEP - 1) yield;
        if (entry.cells !== mine) return; // built anew or dropped meanwhile
        build(list[i], houses, boxes);
      }
    };
    const buildCell = function* (i: number) {
      const plan = cells[i], houses = new Houses(cx, cz), boxes: Structure[] = [];
      yield* buildAll(plan.towers, houses, boxes);
      const towers = houses.count;
      yield* buildAll(plan.large, houses, boxes);
      const upToLarge = houses.count;
      yield* buildAll(plan.small, houses, boxes);
      yield;
      if (!houses.count || entry.cells !== mine) return;
      if (entry.before) solid[i] = boxes;
      else forMap.world?.setSolids(solids(entry.tile, i), boxes);
      const mesh = houses.mesh(`worldBldg@${name}/${i}`, scene, material, pool);
      if (entry.before) mesh.setEnabled(false);
      still(mesh);
      const { centerWorld: { x, z }, extendSizeWorld: half } = mesh.getBoundingInfo().boundingBox;
      mine[i] = { mesh, x, z, around: Math.hypot(half.x, half.z), towers, large: upToLarge, all: houses.count };
    };
    // One a job: a dense tile in one held a phone's frame for a quarter of a second.
    let left = cells.length;
    const whole = () => {
      version++;
      if (!entry.before) return;
      dropCells(entry, entry.before);
      entry.before = undefined;
      solid.forEach((boxes, i) => forMap.world?.setSolids(solids(entry.tile, i), boxes));
    };
    cells.forEach((plan, i) => {
      const job = function* () {
        yield* buildCell(i);
        if (entry.cells !== mine) return;
        if (!--left) whole();
        show(entry, enabled);
      };
      if (plan.towers.length + plan.large.length + plan.small.length) builds.add(plan, job);
      else left--;
    });
    if (!left) whole();
    buildCity(entry, ready);
    show(entry, enabled);
  }

  function still(mesh: Mesh) {
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    batch.add(mesh, { pick: ({ globalPosition: eye }, out) => seenRun(mesh, eye.x, eye.z, out) });
  }

  function ready(mesh?: Mesh) {
    if (mesh) still(mesh);
    version++;
  }

  /** The place's own buildings on a tile, as the world's are. */
  function ownIn(tile: TileKey): Built[] {
    if (!map?.origin || !cityOf(tile)) return [];
    const r = tileRect(map.origin, tile), found: Built[] = [];
    let first = false;
    for (const s of map.structures) {
      if (!isBuildingKind(s.kind)) continue;
      if (!s.joined) first = s.x >= r.x0 && s.x < r.x1 && s.z >= r.z0 && s.z < r.z1;
      if (!first || s.removed) continue;
      const ground = s.ground ?? 0;
      found.push({
        u: (s.x - r.x0) / (r.x1 - r.x0), v: (s.z - r.z0) / (r.z1 - r.z0), width: s.width, length: s.length, heading: s.heading ?? 0,
        eave: s.top - ground, ridge: (s.ridge ?? s.top) - ground, kind: s.kind, joined: !!s.joined,
        roof: s.roof, doors: s.doors, walls: s.walls, cover: s.cover, lot: lotAt(s.x, s.z),
      });
    }
    return found;
  }

  function buildCity(entry: TileEntry, ready: (mesh?: Mesh) => void) {
    if (!map?.origin) return;
    const r = tileRect(map.origin, entry.tile), name = tileName(entry.tile);
    if (entry.city) {
      const forMap = map, ground = (x: number, z: number) => heightAt(forMap, x, z);
      // Kept where the ground is as it was: built anew, it would be gone for some frames.
      const old = entry.cityMeshes;
      if (old?.city === entry.city && !old.standsOn(ground)) clearCity(entry);
      if (entry.cityMeshes?.city !== entry.city) entry.cityMeshes = cityMeshes(entry.city, r, name, scene, material, FOUNDATION, ground, -(map.origin.elevation ?? 0), builds, ready, pool, entry.cityMeshes);
    }
  }

  /** Whether it was never built, or what it was built for has changed since. */
  const outdated = (entry: TileEntry) => entry.status === 'ready' && (entry.builtScenery !== scenery
    || !entry.footing || !!map && entry.footing.isLeft(map.world?.chunksIn(tileRect(map.origin!, entry.tile)) ?? [], (x, z) => heightAt(map!, x, z), MOVED));

  function queueBuild(entry: TileEntry) {
    if (outdated(entry)) builds.add(entry, () => { if (loaded.get(tileName(entry.tile)) === entry && outdated(entry)) buildTileMeshes(entry); });
  }

  /** Asks for a tile's buildings, or once more for one's whose server did not answer: what came then stays until all is there. */
  function load(tile: TileKey, entry: TileEntry = { tile, status: 'loading', cells: [], used: clock }) {
    const name = tileName(tile), forMap = map!;
    entry.again = undefined;
    loaded.set(name, entry);
    let silent = false;
    const noAnswer = () => { silent = true; return undefined; };
    const isGone = () => map !== forMap || loaded.get(name) !== entry;
    // Far off where the place's own tall buildings stand already, a flight does not wait for the rest.
    const add = skyline && !nearBy.has(name) ? builds.addFar : builds.add;
    /** The city's buildings on it, in place of those of before. */
    const stand = function* (file: ArrayBuffer | Uint8Array) {
      const city = yield* decodingCityTile(file);
      if (isGone()) return;
      fitBridges(city, tile, forMap.origin!);
      if (forMap.world) yield* (forMap.world.city ??= new CitySolids()).adding(name, city, tileRect(forMap.origin!, tile));
      if (!isGone()) entry.city = city;
    };
    let streamed: ArrayBuffer | undefined;
    // One of another version (a places server not started again since) leaves the map's own.
    const city = cityOf(tile) && fetchTileFile('city', name, CITY_MODELS_VERSION).then((buf) => { if (buf && isCityTile(new Uint8Array(buf))) streamed = buf; }, noAnswer);
    // Its job is before the streamed one's, which waits for the same file.
    const own = cityOf(tile) && !entry.city && skyline?.then((pack) => {
      const file = pack && tileIn(pack, `city/${name}.bin`);
      if (file && isCityTile(file)) builds.add({}, function* () { if (!isGone() && !streamed) yield* stand(file); });
    });
    void Promise.all([fetchTileFile('buildings', name, WORLD_BUILDINGS_VERSION).catch(noAnswer), city, own])
      .then(([buf]) => add({}, function* () {
        if (isGone()) return;
        if (silent) entry.again = later(clock);
        if (silent && entry.status === 'ready') return;
        if (!buf && !streamed && !entry.city && !ownIn(tile).length) {
          entry.status = 'missing';
          return;
        }
        try {
          entry.buildings = buf ? decodeWorldBuildings(buf) : [];
          if (streamed) yield* stand(streamed);
          if (isGone()) return;
          entry.status = 'ready';
          entry.footing = undefined; // built anew with what has come
          if (nearBy.has(name)) queueBuild(entry);
        } catch {
          entry.status = 'missing';
        }
      }))
      .catch(() => {
        if (loaded.get(name) === entry) entry.status = 'missing';
      });
  }

  function drop(name: string) {
    const entry = loaded.get(name);
    if (entry) {
      clearMeshes(entry);
      clearCity(entry);
      map?.world?.city?.remove(name);
    }
    loaded.delete(name);
  }

  /** Under way: a part each frame. */
  let choosingNow: Generator<void, void> | undefined;
  /** Looks which tiles are wanted round the eye and what of each is shown: a tile a step, as all at once are 1 to 5 ms of a headset's frame. */
  function* choosing() {
    if (!map || !enabled) return;
    const forMap = map, x = eyeX, z = eyeZ;
    const wanted = worldBuildingTilesAround(map.origin!, x, z, PRESET[scenery].reach, WORLD_BUILDING_ZOOM), active = new Set<string>();
    nearBy = new Set(wanted.map(tileName));
    // A city's farther tiles, for its skyline.
    for (const tile of worldBuildingTilesAround(map.origin!, x, z, PRESET[scenery].skyline, WORLD_BUILDING_ZOOM)) if (cityOf(tile) && !nearBy.has(tileName(tile))) wanted.push(tile);
    for (const tile of wanted) {
      yield;
      if (map !== forMap) return;
      active.add(tileName(tile));
      want(tile, forMap);
    }
    for (const [name, entry] of loaded) if (!active.has(name)) show(entry, false);
    const most = tilesKept(KEEP, ROOM, active.size);
    if (loaded.size > most) {
      const old = [...loaded.entries()].filter(([name]) => !active.has(name)).sort((a, b) => a[1].used - b[1].used);
      for (const [name] of old.slice(0, loaded.size - most)) drop(name);
    }
  }
  function want(tile: TileKey, forMap: FieldMap) {
    const name = tileName(tile), entry = loaded.get(name);
    if (!entry) {
      if (groundUnder(forMap, terrainSkip, tile)) load(tile);
      return;
    }
    entry.used = clock;
    if (isDue(entry, clock)) load(tile, entry);
    const isCityNew = () => !!entry.city && entry.cityMeshes?.city !== entry.city;
    if (nearBy.has(name) && entry.status === 'ready') queueBuild(entry);
    else if (isCityNew()) builds.add(entry, () => { if (map === forMap && loaded.get(name) === entry && isCityNew()) { buildCity(entry, ready); show(entry, enabled); } });
    show(entry, enabled);
  }

  return {
    setMap(next: FieldMap | undefined, nextScenery: SceneryDetail) {
      const sameMap = next === map;
      scenery = nextScenery;
      concrete(scenery === 'high' || scenery === 'ultra');
      if (sameMap) {
        // A little each frame, as they stream in: all at once held a frame on a change of detail.
        for (const entry of loaded.values()) queueBuild(entry);
        wait = 0;
        return;
      }
      for (const name of [...loaded.keys()]) drop(name);
      map = next?.origin ? next : undefined;
      skyline = map?.skyline ? fetchSkyline(map.skyline) : undefined;
      paving = pavingOf(map);
      terrainSkip = map?.terrain ? terrainReach(map.terrain) : 0;
      let maxBldg = 0;
      if (map) {
        for (const s of map.structures) {
          if (s.kind === 'house' || s.kind === 'building' || s.kind === 'hangar') {
            maxBldg = Math.max(maxBldg, Math.abs(s.x), Math.abs(s.z));
          }
        }
      }
      buildingSkip = maxBldg > 0 ? maxBldg + 25 : 0;
      wait = 0;
    },
    /** What casts the scenery's shadows (sceneryShade.ts): every tile's, near the eye or not. */
    casters(): Mesh[] {
      if (!enabled) return [];
      const all: Mesh[] = [];
      for (const entry of loaded.values()) all.push(...(entry.before ?? entry.cells).flatMap((c) => c?.mesh ?? []), ...entry.cityMeshes?.casters() ?? []);
      return all;
    },
    /** Another number whenever casters() changes. */
    get version() { return version; },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      version++;
      for (const entry of loaded.values()) show(entry, on);
    },
    update(dt: number, x: number, z: number) {
      if (!map || !enabled) return;
      clock += dt;
      wait -= dt;
      if (choosingNow) {
        const until = performance.now() + SHARE;
        do if (choosingNow.next().done) choosingNow = undefined; while (choosingNow && performance.now() < until);
        return;
      }
      if (wait > 0) return;
      wait = EVERY;
      eyeX = x;
      eyeZ = z;
      choosingNow = choosing();
    },
    dispose() {
      for (const name of [...loaded.keys()]) drop(name);
      batch.dispose();
      material.dispose();
    },
  };
}
