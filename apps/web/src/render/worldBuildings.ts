// Global buildings streamed on the shared Web Mercator z14 grid (core worldBuildings.ts, baked
// on demand by geodata -> tiles/buildings/14/x/y.bin in FLWB v1 format).
//
// Each z14 tile (~1.8 km square) is drawn with at most 4 thin-instanced meshes (open-topped walls,
// flat roofs, pitched roof slopes, gable ends) positioned at the tile's centre (float32-safe under
// floating origin). Walls omit their hidden top face so roofs never z-fight at long view distances.
// Buildings inside a built POI's own buildings.json reach or overlapping runways/aprons are skipped
// so there is zero overlap.
import { instances } from './tiles';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap, type Structure } from '@f-light/core/map';
import type { SceneryDetail } from '@f-light/core/settings';
import { terrainReach, type TerrainChunk } from '@f-light/core/terrain';
import { tileName, tileRect, type TileKey } from '@f-light/core/worldTiles';
import {
  decodeWorldBuildings, WORLD_BUILDING_ZOOM, worldBuildingTilesAround, type WorldBuilding,
} from '@f-light/core/worldBuildings';
import { PLACES_BASE_URL, resolveUrlPath } from '../platform/places';
import { sameGround, type BuildQueue } from './buildQueue';
import { receiveShade } from './sceneryShade';

/** Seconds between checking wanted building tiles around the camera. */
const EVERY = 0.5;
/** Maximum cached z14 building tiles before least-recently-used tiles are evicted. */
const KEEP = 40;
const TILE_CACHE = 'f-light-world-tiles-v1';
/** Foundation depth below ground (m) so buildings on sloped terrain never float. */
const FOUNDATION = 1.2;

const PRESET: Record<SceneryDetail, { reach: number; minArea: number }> = {
  low: { reach: 1000, minArea: 60 },
  medium: { reach: 1600, minArea: 30 },
  high: { reach: 2600, minArea: 0 },
  ultra: { reach: 4500, minArea: 0 },
};

const pick = (n: number) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };
const WALLS = [
  [0.92, 0.92, 0.9], [0.75, 0.76, 0.75], [0.85, 0.8, 0.68],
  [0.68, 0.76, 0.82], [0.9, 0.84, 0.6], [0.78, 0.72, 0.66],
];
const COMMERCIAL = [
  [0.86, 0.84, 0.78], [0.76, 0.78, 0.8], [0.82, 0.8, 0.76], [0.7, 0.74, 0.78],
];
const ROOFS = [
  [0.25, 0.25, 0.27], [0.36, 0.3, 0.26], [0.18, 0.18, 0.2], [0.42, 0.42, 0.42],
];
// Uniform membrane/gravel shade for flat roofs so overlapping same-height wings (e.g. airport
// terminals and commercial blocks in OSM) share identical shading and never z-fight at distance.
const FLAT_ROOF_COL = [0.35, 0.36, 0.38];

/** Four vertical sides of a unit box (no top or bottom face, so roofs never z-fight walls). */
function createWallSides(name: string, scene: Scene): Mesh {
  const positions = [
    // -Z
    -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5,
    // +Z
    0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5,
    // -X
    -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5,
    // +X
    0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5,
  ];
  const indices = [
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
    12, 13, 14, 12, 14, 15,
  ];
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = [];
  VertexData.ComputeNormals(positions, indices, data.normals);
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}

/** Unit horizontal quad (+Y normal) capping a flat-roofed building at y = 0. */
function createFlatRoof(name: string, scene: Scene): Mesh {
  const positions = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5];
  const indices = [0, 1, 2, 0, 2, 3];
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = [];
  VertexData.ComputeNormals(positions, indices, data.normals);
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}

function createPrism(name: string, scene: Scene, part: 'slopes' | 'ends'): Mesh {
  const positions = part === 'slopes'
    ? [-0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5, 0.5, 0, -0.5]
    : [-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, 0, 1, 0.5];
  const indices = part === 'slopes' ? [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7] : [0, 1, 2, 3, 4, 5];
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = [];
  VertexData.ComputeNormals(positions, indices, data.normals);
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}

interface TileEntry {
  tile: TileKey;
  status: 'loading' | 'ready' | 'missing';
  buildings?: WorldBuilding[];
  meshes: Mesh[];
  builtScenery?: SceneryDetail;
  builtGround?: TerrainChunk[];
  used: number;
}

async function fetchRemoteCached(url: string): Promise<Response | undefined> {
  const useCache = !import.meta.env.DEV && typeof caches !== 'undefined';
  if (useCache) {
    try {
      const cache = await caches.open(TILE_CACHE);
      const hit = await cache.match(url);
      if (hit?.ok) return hit;
      const res = await fetch(url);
      if (res.ok) void cache.put(url, res.clone()).catch(() => {});
      return res;
    } catch {
      /* fall through */
    }
  }
  return fetch(url);
}

/** True when (x, z) lies inside a runway, taxiway, or apron (plus safety clearance). */
function onPaving(structures: readonly Structure[], x: number, z: number): boolean {
  for (const s of structures) {
    if (s.kind !== 'runway' && s.kind !== 'taxiway' && s.kind !== 'apron') continue;
    const h = s.heading ?? 0;
    const sin = Math.sin(h), cos = Math.cos(h);
    const dx = x - s.x, dz = z - s.z;
    const along = dx * sin + dz * cos;
    const across = dx * cos - dz * sin;
    const marginL = s.kind === 'runway' ? 50 : 10;
    const marginW = s.kind === 'runway' ? 20 : 10;
    if (Math.abs(along) < s.length / 2 + marginL && Math.abs(across) < s.width / 2 + marginW) return true;
  }
  return false;
}

function applyThinInstances(mesh: Mesh, matrices: readonly Matrix[], colors: readonly number[]): void {
  instances(mesh, matrices);
  mesh.thinInstanceSetBuffer('color', new Float32Array(colors), 4, true);
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  mesh.freezeWorldMatrix();
}

export function createWorldBuildings(scene: Scene, builds: BuildQueue) {
  const wallMaterial = new StandardMaterial('worldBuildingWall', scene);
  wallMaterial.diffuseColor = Color3.White();
  wallMaterial.specularColor = Color3.Black();
  receiveShade(wallMaterial, true);
  wallMaterial.freeze();

  // Slight depth bias so roofs always win cleanly over wall/gable edges at long distances.
  const roofMaterial = new StandardMaterial('worldBuildingRoof', scene);
  roofMaterial.diffuseColor = Color3.White();
  roofMaterial.specularColor = Color3.Black();
  roofMaterial.zOffset = -1;
  roofMaterial.zOffsetUnits = -4;
  receiveShade(roofMaterial, true);
  roofMaterial.freeze();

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

  async function fetchTile(name: string): Promise<ArrayBuffer | undefined> {
    const local = await fetch(`tiles/buildings/${name}.bin`).catch(() => undefined);
    if (local?.ok) return local.arrayBuffer();
    if (PLACES_BASE_URL) {
      const remote = await fetchRemoteCached(resolveUrlPath(PLACES_BASE_URL, `tiles/buildings/${name}.bin`)).catch(() => undefined);
      if (remote?.ok) return remote.arrayBuffer();
    }
    return undefined;
  }

  function hasGroundFor(tile: TileKey): boolean {
    if (!map?.origin) return false;
    const r = tileRect(map.origin, tile);
    const inLocal = (x: number, z: number) => Math.abs(x) < terrainSkip && Math.abs(z) < terrainSkip;
    for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1]]) {
      if (inLocal(x, z)) continue;
      if (map.world?.heightAt(x, z) === undefined) return false;
    }
    return true;
  }

  function clearMeshes(entry: TileEntry) {
    if (entry.meshes.length) version++;
    for (const m of entry.meshes) m.dispose(false, false); // keep shared material
    entry.meshes = [];
    entry.builtScenery = undefined;
    entry.builtGround = undefined;
  }

  function buildTileMeshes(entry: TileEntry) {
    if (!map?.origin || !entry.buildings) return;
    if (!hasGroundFor(entry.tile)) return;
    clearMeshes(entry);

    const { minArea } = PRESET[scenery];
    const r = tileRect(map.origin, entry.tile);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const width = r.x1 - r.x0, depth = r.z1 - r.z0;
    const seedBase = entry.tile.x * 53 + entry.tile.y * 131;

    const wallMats: Matrix[] = [], wallCols: number[] = [];
    const flatRoofMats: Matrix[] = [], flatRoofCols: number[] = [];
    const slopeMats: Matrix[] = [], slopeCols: number[] = [];
    const gableMats: Matrix[] = [], gableCols: number[] = [];

    for (let i = 0; i < entry.buildings.length; i++) {
      const b = entry.buildings[i];
      if (minArea > 0 && b.width * b.length < minArea) continue;
      const x = r.x0 + b.u * width;
      const z = r.z0 + b.v * depth;
      // Skip buildings already provided by the POI's own buildings.json or overlapping paving.
      if (buildingSkip > 0 && Math.abs(x) < buildingSkip && Math.abs(z) < buildingSkip) continue;
      if (paving.length && onPaving(paving, x, z)) continue;

      const ground = heightAt(map, x, z);
      const lx = x - cx, lz = z - cz;
      const turn = Quaternion.RotationAxis(Vector3.Up(), b.heading);
      const h = b.eave + FOUNDATION;
      const wallCol = b.kind === 'house'
        ? WALLS[Math.floor(pick(seedBase + i) * WALLS.length)]
        : COMMERCIAL[Math.floor(pick(seedBase + i) * COMMERCIAL.length)];
      const roofCol = ROOFS[Math.floor(pick(seedBase + i + 0.5) * ROOFS.length)];

      wallMats.push(Matrix.Compose(new Vector3(b.width, h, b.length), turn, new Vector3(lx, ground + b.eave - h / 2, lz)));
      wallCols.push(wallCol[0], wallCol[1], wallCol[2], 1);

      if (b.ridge > b.eave + 0.2) {
        const rise = b.ridge - b.eave;
        const eave = 0.35;
        const drop = eave * rise / Math.max(1, b.width / 2);
        slopeMats.push(Matrix.Compose(
          new Vector3(b.width + 2 * eave, rise + drop, b.length + 2 * eave),
          turn,
          new Vector3(lx, ground + b.eave - drop, lz),
        ));
        slopeCols.push(roofCol[0], roofCol[1], roofCol[2], 1);
        gableMats.push(Matrix.Compose(
          new Vector3(b.width, rise, b.length),
          turn,
          new Vector3(lx, ground + b.eave, lz),
        ));
        gableCols.push(wallCol[0], wallCol[1], wallCol[2], 1);
      } else {
        flatRoofMats.push(Matrix.Compose(
          new Vector3(b.width, 1, b.length),
          turn,
          new Vector3(lx, ground + b.eave, lz),
        ));
        flatRoofCols.push(FLAT_ROOF_COL[0], FLAT_ROOF_COL[1], FLAT_ROOF_COL[2], 1);
      }
    }

    entry.builtScenery = scenery;
    entry.builtGround = map.world?.chunksIn(r) ?? [];

    const name = tileName(entry.tile);
    const meshes: Mesh[] = [];
    if (wallMats.length) {
      const m = createWallSides(`worldBldgWall@${name}`, scene);
      m.material = wallMaterial;
      m.position.set(cx, 0, cz);
      applyThinInstances(m, wallMats, wallCols);
      m.setEnabled(enabled);
      meshes.push(m);
    }
    if (flatRoofMats.length) {
      const m = createFlatRoof(`worldBldgFlatRoof@${name}`, scene);
      m.material = roofMaterial;
      m.position.set(cx, 0, cz);
      applyThinInstances(m, flatRoofMats, flatRoofCols);
      m.setEnabled(enabled);
      meshes.push(m);
    }
    if (slopeMats.length) {
      const m = createPrism(`worldBldgSlope@${name}`, scene, 'slopes');
      m.material = roofMaterial;
      m.position.set(cx, 0, cz);
      applyThinInstances(m, slopeMats, slopeCols);
      m.setEnabled(enabled);
      meshes.push(m);
    }
    if (gableMats.length) {
      const m = createPrism(`worldBldgGable@${name}`, scene, 'ends');
      m.material = wallMaterial;
      m.position.set(cx, 0, cz);
      applyThinInstances(m, gableMats, gableCols);
      m.setEnabled(enabled);
      meshes.push(m);
    }
    entry.meshes = meshes;
    if (meshes.length) version++;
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
    void fetchTile(name)
      .then((buf) => {
        if (map !== forMap || loaded.get(name) !== entry) return;
        if (!buf) {
          entry.status = 'missing';
          return;
        }
        try {
          entry.buildings = decodeWorldBuildings(buf);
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
    if (entry) clearMeshes(entry);
    loaded.delete(name);
  }

  return {
    setMap(next: FieldMap | undefined, nextScenery: SceneryDetail) {
      const sameMap = next === map;
      scenery = nextScenery;
      if (sameMap) {
        for (const entry of loaded.values()) {
          if (entry.status === 'ready') buildTileMeshes(entry);
        }
        wait = 0;
        return;
      }
      for (const name of [...loaded.keys()]) drop(name);
      map = next?.origin ? next : undefined;
      paving = map ? map.structures.filter((s) => s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron') : [];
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
      for (const entry of loaded.values()) all.push(...entry.meshes);
      return all;
    },
    /** Another number whenever casters() changes. */
    get version() { return version; },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      version++;
      for (const entry of loaded.values()) {
        for (const m of entry.meshes) m.setEnabled(on);
      }
    },
    update(dt: number, x: number, z: number) {
      if (!map || !enabled) return;
      clock += dt;
      if ((wait -= dt) > 0) return;
      wait = EVERY;
      const reach = PRESET[scenery].reach;
      const wanted = worldBuildingTilesAround(map.origin!, x, z, reach, WORLD_BUILDING_ZOOM);
      const active = new Set<string>();
      for (const tile of wanted) {
        const name = tileName(tile);
        active.add(name);
        const entry = loaded.get(name);
        if (!entry) {
          if (hasGroundFor(tile)) load(tile);
        } else {
          entry.used = clock;
          queueBuild(entry);
          for (const m of entry.meshes) m.setEnabled(enabled);
        }
      }
      for (const [name, entry] of loaded) {
        if (!active.has(name)) {
          for (const m of entry.meshes) m.setEnabled(false);
        }
      }
      if (loaded.size > KEEP) {
        const old = [...loaded.entries()].filter(([name]) => !active.has(name)).sort((a, b) => a[1].used - b[1].used);
        for (const [name] of old.slice(0, loaded.size - KEEP)) drop(name);
      }
    },
    dispose() {
      for (const name of [...loaded.keys()]) drop(name);
      wallMaterial.dispose();
      roofMaterial.dispose();
    },
  };
}
