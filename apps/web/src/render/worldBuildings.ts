// Global buildings streamed on the shared Web Mercator z14 grid (core worldBuildings.ts, baked
// on demand by geodata -> tiles/buildings/14/x/y.bin in FLWB v2 format).
//
// Each z14 tile (~1.8 km square) is drawn with at most 4 thin-instanced meshes (open-topped walls,
// flat roofs, pitched roof slopes, gable ends) positioned at the tile's centre (float32-safe under
// floating origin). Walls omit their hidden top face so roofs never z-fight at long view distances.
// Buildings inside a built POI's own buildings.json reach or overlapping runways/aprons are skipped
// so there is zero overlap.
//
// Where a city's own model is open (core cityModels.ts, tiles/city), its buildings (cityModels.ts)
// stand in place of the map's.
import { cityOf, CITY_MODELS_VERSION, covered, decodeCityTile, type CityTile } from '@f-light/core/cityModels';
import { cityMeshes, type CityMeshes } from './cityModels';
import { facadeOf, wallColour, wallLot } from './facades';
import { Houses, houseMaterial } from './houses';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap, type Structure } from '@f-light/core/map';
import type { SceneryDetail } from '@f-light/core/settings';
import { terrainReach, type TerrainChunk } from '@f-light/core/terrain';
import { tileName, tileRect, type TileKey } from '@f-light/core/worldTiles';
import {
  decodeWorldBuildings, WORLD_BUILDING_ZOOM, WORLD_BUILDINGS_VERSION, worldBuildingTilesAround, type WorldBuilding,
} from '@f-light/core/worldBuildings';
import { sameGround, type BuildQueue } from './buildQueue';
import { receiveShade } from './sceneryShade';
import { fetchTileFile, groundUnder, onPaving, pavingOf, type Clearance } from './worldFiles';

/** Seconds between checking wanted building tiles around the camera. */
const EVERY = 0.5;
/** Maximum cached z14 building tiles before least-recently-used tiles are evicted. */
const KEEP = 40;
/** No buildings this near paving: past a runway's ends, beside it, round the rest (m). */
const CLEAR: Clearance = { ends: 50, sides: 20, other: 10 };
/** Foundation depth below ground (m) so buildings on sloped terrain never float. */
const FOUNDATION = 1.2;

/** reach: how far buildings are drawn; itself, detail: a city's models as they are, not simpler, and their small parts (m); minArea: no smaller ones (m²). */
const PRESET: Record<SceneryDetail, { reach: number; minArea: number; itself: number; detail: number }> = {
  low: { reach: 1000, minArea: 60, itself: 400, detail: 0 },
  medium: { reach: 1600, minArea: 30, itself: 800, detail: 200 },
  high: { reach: 2600, minArea: 0, itself: 1300, detail: 450 },
  ultra: { reach: 4500, minArea: 0, itself: 3500, detail: 1200 },
};

const pick = (n: number) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };
const ROOFS = [
  [0.25, 0.25, 0.27], [0.36, 0.3, 0.26], [0.18, 0.18, 0.2], [0.42, 0.42, 0.42],
];
// Uniform membrane/gravel shade for flat roofs so overlapping same-height wings (e.g. airport
// terminals and commercial blocks in OSM) share identical shading and never z-fight at distance.
const FLAT_ROOF_COL = [0.35, 0.36, 0.38];

interface TileEntry {
  tile: TileKey;
  status: 'loading' | 'ready' | 'missing';
  buildings?: WorldBuilding[];
  city?: CityTile;
  cityMeshes?: CityMeshes;
  meshes: Mesh[];
  builtScenery?: SceneryDetail;
  builtGround?: TerrainChunk[];
  used: number;
}


export function createWorldBuildings(scene: Scene, builds: BuildQueue) {
  const material = houseMaterial(new StandardMaterial('worldBuildings', scene));
  material.diffuseColor = Color3.White();
  material.specularColor = Color3.Black();
  receiveShade(material, true);
  material.freeze();

  const loaded = new Map<string, TileEntry>();
  let map: FieldMap | undefined;
  let paving: Structure[] = [];
  let terrainSkip = 0;
  let buildingSkip = 0;
  let scenery: SceneryDetail = 'high';
  let enabled = true;
  let wait = 0;
  let clock = 0;
  /** Another number whenever what casts changes (sceneryShade.ts). */
  let version = 0;

  function clearMeshes(entry: TileEntry) {
    if (entry.meshes.length) version++;
    for (const m of entry.meshes) m.dispose(false, false); // keep shared material
    entry.meshes = [];
    entry.builtScenery = undefined;
    entry.builtGround = undefined;
  }

  function clearCity(entry: TileEntry) {
    if (entry.cityMeshes) version++;
    entry.cityMeshes?.dispose();
    entry.cityMeshes = undefined;
  }

  let eyeX = 0, eyeZ = 0;
  function show(entry: TileEntry, on: boolean) {
    for (const m of entry.meshes) m.setEnabled(on);
    if (on) entry.cityMeshes?.show(eyeX, eyeZ, PRESET[scenery]);
    else entry.cityMeshes?.hide();
  }

  function buildTileMeshes(entry: TileEntry) {
    if (!map?.origin || !entry.buildings) return;
    if (!groundUnder(map, terrainSkip, entry.tile)) return;
    clearMeshes(entry);

    const { minArea } = PRESET[scenery];
    const r = tileRect(map.origin, entry.tile);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const width = r.x1 - r.x0, depth = r.z1 - r.z0;
    const seedBase = entry.tile.x * 53 + entry.tile.y * 131;

    const houses = new Houses(cx, cz);
    let any = false;
    let n = 0, area = 0, tall = 0; // the building's number, which its colours go by, the ground all its parts cover and the highest's height
    /** Whether the city's own model has this one: a good part of its ground is built on there. */
    const inCity = (b: WorldBuilding) => {
      if (!entry.city) return false;
      const sin = Math.sin(b.heading), cos = Math.cos(b.heading);
      let on = 0;
      for (const p of [-0.33, 0, 0.33]) for (const q of [-0.33, 0, 0.33]) {
        const x = p * b.width, z = q * b.length;
        if (covered(entry.city.cover, b.u + (x * cos + z * sin) / width, b.v + (z * cos - x * sin) / depth)) on++;
      }
      return on >= 3;
    };
    for (let i = 0; i < entry.buildings.length; i++) {
      const b = entry.buildings[i];
      if (!b.joined) {
        n = i;
        area = b.width * b.length;
        tall = b.eave;
        for (let j = i + 1; entry.buildings[j]?.joined; j++) {
          area += entry.buildings[j].width * entry.buildings[j].length;
          tall = Math.max(tall, entry.buildings[j].eave);
        }
      }
      if (area < minArea) continue;
      const x = r.x0 + b.u * width;
      const z = r.z0 + b.v * depth;
      // Skip buildings already provided by the POI's own buildings.json or overlapping paving.
      if (buildingSkip > 0 && Math.abs(x) < buildingSkip && Math.abs(z) < buildingSkip) continue;
      if (paving.length && onPaving(paving, x, z, CLEAR)) continue;

      if (inCity(b)) continue;

      const ground = heightAt(map, x, z);
      const roofCol = ROOFS[Math.floor(pick(seedBase + n + 0.5) * ROOFS.length)];

      const pitched = b.ridge > b.eave + 0.2;
      const lot = wallLot(seedBase + n, tall);
      const facade = facadeOf({ kind: b.kind, tall, area, flat: !pitched }, pick(lot + 0.25));
      houses.add({
        x, z, heading: b.heading, width: b.width, length: b.length, foot: ground - FOUNDATION, ground, top: ground + b.eave,
        ridge: pitched ? ground + b.ridge : undefined, eave: 0.35, facade, wall: wallColour(facade, pick(lot)),
        roof: pitched ? roofCol : FLAT_ROOF_COL,
      });
      any = true;
    }

    entry.builtScenery = scenery;
    entry.builtGround = map.world?.chunksIn(r) ?? [];

    const name = tileName(entry.tile);
    const ready = (mesh: Mesh) => {
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.freezeWorldMatrix();
      version++;
    };
    if (any) entry.meshes.push(houses.mesh(`worldBldg@${name}`, scene, material));
    entry.meshes.forEach(ready);
    if (entry.city) {
      const forMap = map, ground = (x: number, z: number) => heightAt(forMap, x, z);
      // Kept where the ground is as it was: built anew, it would be gone for some frames.
      if (entry.cityMeshes && !entry.cityMeshes.standsOn(ground)) clearCity(entry);
      const stands = (x: number, z: number) => !(buildingSkip > 0 && Math.abs(x) < buildingSkip && Math.abs(z) < buildingSkip);
      entry.cityMeshes ??= cityMeshes(entry.city, r, name, scene, material, FOUNDATION, stands, ground, builds, ready);
    }
    show(entry, enabled);
  }

  /** Whether it was never built, or what it was built for has changed since. */
  const outdated = (entry: TileEntry) => entry.status === 'ready' && (entry.builtScenery !== scenery
    || !sameGround(entry.builtGround, map?.world?.chunksIn(tileRect(map.origin!, entry.tile)) ?? []));

  function queueBuild(entry: TileEntry) {
    if (outdated(entry)) builds.add(entry, () => { if (loaded.get(tileName(entry.tile)) === entry && outdated(entry)) buildTileMeshes(entry); });
  }

  function load(tile: TileKey) {
    const name = tileName(tile), forMap = map!;
    const entry: TileEntry = { tile, status: 'loading', meshes: [], used: clock };
    loaded.set(name, entry);
    const city = cityOf(tile) ? fetchTileFile('city', name, CITY_MODELS_VERSION).catch(() => undefined) : undefined;
    void Promise.all([fetchTileFile('buildings', name, WORLD_BUILDINGS_VERSION), city])
      .then(([buf, cityBuf]) => {
        if (map !== forMap || loaded.get(name) !== entry) return;
        if (!buf && !cityBuf) {
          entry.status = 'missing';
          return;
        }
        try {
          entry.buildings = buf ? decodeWorldBuildings(buf) : [];
          if (cityBuf) entry.city = decodeCityTile(cityBuf);
          entry.status = 'ready';
          queueBuild(entry);
        } catch {
          entry.status = 'missing';
        }
      })
      .catch(() => {
        if (loaded.get(name) === entry) entry.status = 'missing';
      });
  }

  function drop(name: string) {
    const entry = loaded.get(name);
    if (entry) {
      clearMeshes(entry);
      clearCity(entry);
    }
    loaded.delete(name);
  }

  return {
    setMap(next: FieldMap | undefined, nextScenery: SceneryDetail) {
      const sameMap = next === map;
      scenery = nextScenery;
      if (sameMap) {
        // A little each frame, as they stream in: all at once held a frame on a change of detail.
        for (const entry of loaded.values()) queueBuild(entry);
        wait = 0;
        return;
      }
      for (const name of [...loaded.keys()]) drop(name);
      map = next?.origin ? next : undefined;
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
      for (const entry of loaded.values()) all.push(...entry.meshes, ...entry.cityMeshes?.casters() ?? []);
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
      if ((wait -= dt) > 0) return;
      wait = EVERY;
      eyeX = x;
      eyeZ = z;
      const reach = PRESET[scenery].reach;
      const wanted = worldBuildingTilesAround(map.origin!, x, z, reach, WORLD_BUILDING_ZOOM);
      const active = new Set<string>();
      for (const tile of wanted) {
        const name = tileName(tile);
        active.add(name);
        const entry = loaded.get(name);
        if (!entry) {
          if (groundUnder(map, terrainSkip, tile)) load(tile);
        } else {
          entry.used = clock;
          queueBuild(entry);
          show(entry, enabled);
        }
      }
      for (const [name, entry] of loaded) {
        if (!active.has(name)) {
          show(entry, false);
        }
      }
      if (loaded.size > KEEP) {
        const old = [...loaded.entries()].filter(([name]) => !active.has(name)).sort((a, b) => a[1].used - b[1].used);
        for (const [name] of old.slice(0, loaded.size - KEEP)) drop(name);
      }
    },
    dispose() {
      for (const name of [...loaded.keys()]) drop(name);
      material.dispose();
    },
  };
}
