// Distant forests streamed on the shared Web Mercator z14 grid (core worldTrees.ts, baked by
// geodata: pnpm world-trees / build-place --world -> tiles/trees/14/x/y.bin).
//
// Each z14 tile (~1.8 km square) is drawn as ONE thin-instanced impostor mesh positioned at the
// tile's centre (per-tile local origin, float32-safe under floating origin). Trees inside the
// POI's own dense trees.bin reach or on runways/aprons are skipped so there is zero overlap.
// On High and Ultra each tile also has a mesh per kind that only casts the scenery's shadows
// (vegetation.ts createWorldTreeCasters, sceneryShade.ts), never drawn by a camera.
import { instances } from './tiles';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, treeShown, type FieldMap, type Structure } from '@f-light/core/map';
import type { SceneryDetail, Season } from '@f-light/core/settings';
import { terrainReach, type TerrainChunk } from '@f-light/core/terrain';
import { tileName, tileRect, type TileKey } from '@f-light/core/worldTiles';
import { decodeWorldTrees, WORLD_TREE_ZOOM, worldTreeTilesAround, type WorldTree } from '@f-light/core/worldTrees';
import { reportMissing } from '../platform/errors';
import { PLACES_BASE_URL, resolveUrlPath } from '../platform/places';
import { sameGround, type BuildQueue } from './buildQueue';
import { createWorldImpostorTemplate, createWorldTreeCasters, KINDS, loadTreeImpostors, type Kind, type TreeImpostors } from './vegetation';

/** Seconds between checking wanted tree tiles around the camera. */
const EVERY = 0.5;
/** Maximum cached z14 tree tiles before least-recently-used tiles are evicted. */
const KEEP = 64;
const TILE_CACHE = 'f-light-world-tiles-v1';

/** casts: whether the trees cast the scenery's shadows (as the map's trees do there). */
const PRESET: Record<SceneryDetail, { reach: number; share: number; casts: boolean }> = {
  low: { reach: 1200, share: 0.45, casts: false },
  medium: { reach: 1800, share: 0.75, casts: false },
  high: { reach: 2800, share: 1.0, casts: true },
  ultra: { reach: 5000, share: 1.0, casts: true },
};

type Rgb = readonly [number, number, number];
interface Leaves { summer: Rgb; autumn: readonly Rgb[] }
const OAK: Leaves = { summer: [0.24, 0.36, 0.13], autumn: [[0.46, 0.27, 0.1], [0.52, 0.2, 0.08], [0.38, 0.3, 0.13]] };
const MAPLE: Leaves = { summer: [0.27, 0.41, 0.15], autumn: [[0.9, 0.42, 0.08], [0.78, 0.14, 0.07], [0.9, 0.62, 0.12]] };
const BIRCH: Leaves = { summer: [0.34, 0.47, 0.17], autumn: [[0.88, 0.72, 0.16], [0.8, 0.62, 0.12]] };
const RED_MAPLE: Leaves = { summer: [0.22, 0.33, 0.13], autumn: [[0.76, 0.1, 0.07], [0.86, 0.26, 0.06], [0.62, 0.09, 0.1]] };
const PINE: Leaves = { summer: [0.12, 0.25, 0.12], autumn: [[0.12, 0.24, 0.11]] };
const CEDAR: Leaves = { summer: [0.1, 0.21, 0.13], autumn: [[0.11, 0.2, 0.12]] };
const BROADLEAF: readonly (readonly Leaves[])[] = [
  [OAK, OAK, OAK, OAK, OAK, MAPLE, MAPLE, MAPLE, BIRCH, BIRCH],
  [RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, BIRCH],
  [OAK],
];
const pick = (n: number) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };

/** A square of ground, x and z in the map's frame (m). */
export interface TreeBox { x0: number; z0: number; x1: number; z1: number }
const sameBox = (a: TreeBox | undefined, b: TreeBox | undefined) => a === b
  || (!!a && !!b && a.x0 === b.x0 && a.z0 === b.z0 && a.x1 === b.x1 && a.z1 === b.z1);

interface TileEntry {
  tile: TileKey;
  status: 'loading' | 'ready' | 'missing';
  trees?: WorldTree[];
  mesh?: Mesh;
  /** Per kind with trees here: the shadows' (casts). */
  casters?: Mesh[];
  summer?: Float32Array;
  autumn?: Float32Array;
  builtScenery?: SceneryDetail;
  builtSkip?: TreeBox;
  builtGround?: TerrainChunk[];
  builtSurfaceRev?: number;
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
    const marginL = s.kind === 'runway' ? 60 : 12;
    const marginW = s.kind === 'runway' ? 25 : 12;
    if (Math.abs(along) < s.length / 2 + marginL && Math.abs(across) < s.width / 2 + marginW) return true;
  }
  return false;
}

export function createWorldTrees(scene: Scene, builds: BuildQueue) {
  const loaded = new Map<string, TileEntry>();
  let map: FieldMap | undefined;
  let paving: Structure[] = [];
  let terrainSkip = 0;
  /** Where the place's own trees stand: no streamed ones there. */
  let treeSkip: TreeBox | undefined;
  let scenery: SceneryDetail = 'high';
  let season: Season = 'summer';
  let enabled = true;
  let wait = 0;
  let clock = 0;
  let disposed = false;

  let impostors: TreeImpostors | undefined;
  let template: { quad: Mesh; material: StandardMaterial } | undefined;
  let templateScenery: SceneryDetail | undefined;
  let casterTemplates: ReturnType<typeof createWorldTreeCasters> | undefined;
  /** Another number whenever what casts changes (sceneryShade.ts). */
  let version = 0;

  void loadTreeImpostors(scene).then((assets) => {
    if (disposed) {
      assets.impostor.dispose();
      assets.impostorNormal.dispose();
      return;
    }
    impostors = assets;
    casterTemplates = createWorldTreeCasters(scene, assets);
    ensureTemplate();
    wait = 0;
  }).catch((e: unknown) => { if (!disposed && !scene.isDisposed) reportMissing('far trees', e); });

  function disposeTemplate() {
    template?.quad.dispose(false, false);
    template?.material.dispose(false, false); // keep impostors textures alive across scenery changes
    template = undefined;
    templateScenery = undefined;
  }

  function ensureTemplate() {
    if (!impostors) return;
    if (template && templateScenery === scenery) return;
    for (const entry of loaded.values()) clearMesh(entry); // drawn with the old one's material: built again
    disposeTemplate();
    template = createWorldImpostorTemplate(scene, impostors, PRESET[scenery].reach, scenery === 'high' || scenery === 'ultra');
    templateScenery = scenery;
  }

  async function fetchTile(name: string): Promise<ArrayBuffer | undefined> {
    const local = await fetch(`tiles/trees/${name}.bin`).catch(() => undefined);
    if (local?.ok) return local.arrayBuffer();
    if (PLACES_BASE_URL) {
      const remote = await fetchRemoteCached(resolveUrlPath(PLACES_BASE_URL, `tiles/trees/${name}.bin`)).catch(() => undefined);
      if (remote?.ok) return remote.arrayBuffer();
    }
    return undefined;
  }

  /** True when ground heights are available for all four corners of this z14 tile. */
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

  function clearMesh(entry: TileEntry) {
    entry.mesh?.dispose();
    entry.mesh = undefined;
    if (entry.casters) {
      for (const mesh of entry.casters) mesh.dispose(false, false);
      entry.casters = undefined;
      version++;
    }
    entry.summer = undefined;
    entry.autumn = undefined;
    entry.builtScenery = undefined;
    entry.builtSkip = undefined;
    entry.builtGround = undefined;
    entry.builtSurfaceRev = undefined;
  }

  function buildTileMesh(entry: TileEntry) {
    if (!map?.origin || !template || !entry.trees) return;
    if (!hasGroundFor(entry.tile)) return;
    clearMesh(entry);

    const { share } = PRESET[scenery];
    const r = tileRect(map.origin, entry.tile);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const width = r.x1 - r.x0, depth = r.z1 - r.z0;
    const turn = new Quaternion(), size = new Vector3(), pos = new Vector3();
    const matrices: Matrix[] = [];
    const byKind: Matrix[][] = KINDS.map(() => []);
    const summer: number[] = [];
    const autumn: number[] = [];
    const seedBase = entry.tile.x * 31 + entry.tile.y * 97;

    for (let i = 0; i < entry.trees.length; i++) {
      if (share < 1 && !treeShown(i, share)) continue;
      const t = entry.trees[i];
      const x = r.x0 + t.u * width;
      const z = r.z0 + t.v * depth;
      // Skip trees inside the POI's own dense trees.bin square or on runways/taxiways/aprons.
      if (treeSkip && x > treeSkip.x0 && x < treeSkip.x1 && z > treeSkip.z0 && z < treeSkip.z1) continue;
      if (paving.length && onPaving(paving, x, z)) continue;
      if (map.world?.surfaceAt(x, z, 6)) continue;

      const ground = heightAt(map, x, z);
      const rn = (k: number) => pick(seedBase + i + k * 0.137);
      const conifer = t.kind % 2 === 1;
      const where = Math.min(2, Math.floor(t.kind / 2));
      const yaw = rn(1) * Math.PI * 2;
      const lean = rn(2) * 0.08, leanTo = rn(3) * Math.PI * 2;
      const leaves = conifer
        ? (where === 1 ? CEDAR : PINE)
        : BROADLEAF[where][Math.floor(rn(4) * BROADLEAF[where].length)];
      const shade = 0.82 + rn(5) * 0.36, late = rn(6) < 0.25 ? 0.5 : 1;
      const turned = leaves.autumn[Math.floor(rn(7) * leaves.autumn.length)];
      const sum = leaves.summer.map((c) => c * shade);
      const aut = turned.map((c, k) => (leaves.summer[k] + (c - leaves.summer[k]) * late) * shade);
      const kind: Kind = conifer
        ? (where === 1 || rn(8) < 0.5 ? 'spruce' : 'tall')
        : where === 2 ? 'bush' : leaves === BIRCH ? 'tall' : rn(8) < 0.3 ? 'spread' : 'round';
      const k = KINDS.indexOf(kind);
      const h = t.height, wide = h * (0.85 + rn(9) * 0.3);
      Quaternion.RotationYawPitchRollToRef(yaw, lean * Math.cos(leanTo), lean * Math.sin(leanTo), turn);
      // Local offset relative to the tile's centre (cx, 0, cz) for float32 floating-origin precision.
      const matrix = Matrix.Compose(size.set(wide, h, wide * (0.85 + rn(11) * 0.3)), turn, pos.set(x - cx, ground, z - cz));
      matrices.push(matrix);
      byKind[k].push(matrix);
      summer.push(sum[0], sum[1], sum[2], k);
      autumn.push(aut[0], aut[1], aut[2], k);
    }

    entry.builtScenery = scenery;
    entry.builtSkip = treeSkip;
    entry.builtGround = map.world?.chunksIn(r) ?? [];
    entry.builtSurfaceRev = map.world?.surfaceRevision ?? 0;
    if (!matrices.length) return;

    const mesh = template.quad.clone(`worldTrees@${tileName(entry.tile)}`);
    mesh.makeGeometryUnique();
    mesh.material = template.material;
    mesh.position.set(cx, 0, cz);
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    instances(mesh, matrices);
    const sumArr = new Float32Array(summer);
    const autArr = new Float32Array(autumn);
    const active = new Float32Array(season === 'autumn' ? autArr : sumArr);
    mesh.thinInstanceSetBuffer('tint', active, 4, false);
    mesh.freezeWorldMatrix();
    mesh.setEnabled(enabled);

    entry.mesh = mesh;
    entry.summer = sumArr;
    entry.autumn = autArr;
    if (PRESET[scenery].casts && casterTemplates) {
      entry.casters = byKind.flatMap((kindMatrices, k) => {
        if (!kindMatrices.length) return [];
        // A copy of the geometry, not clone(), which walks every property there is.
        const source = casterTemplates!.meshes[k], caster = new Mesh(`${source.name}@${tileName(entry.tile)}`, scene);
        source.geometry!.copy(caster.name).applyToMesh(caster);
        caster.material = source.material;
        caster.isPickable = false;
        caster.position.set(cx, 0, cz);
        instances(caster, kindMatrices);
        caster.freezeWorldMatrix();
        caster.setEnabled(false);
        return [caster];
      });
      version++;
    }
  }

  /** Whether it was never built, or what it was built for has changed since. */
  const outdated = (entry: TileEntry) => entry.status === 'ready' && (
    entry.builtScenery !== scenery
    || !sameBox(entry.builtSkip, treeSkip)
    || entry.builtSurfaceRev !== (map?.world?.surfaceRevision ?? 0)
    || !sameGround(entry.builtGround, map?.world?.chunksIn(tileRect(map.origin!, entry.tile)) ?? []));

  function queueBuild(entry: TileEntry) {
    if (outdated(entry)) builds.add(entry, () => { if (loaded.get(tileName(entry.tile)) === entry && outdated(entry)) buildTileMesh(entry); });
  }

  function load(tile: TileKey) {
    const name = tileName(tile), forMap = map!;
    const entry: TileEntry = { tile, status: 'loading', used: clock };
    loaded.set(name, entry);
    void fetchTile(name)
      .then((buf) => {
        if (map !== forMap || loaded.get(name) !== entry) return;
        if (!buf) {
          entry.status = 'missing';
          return;
        }
        try {
          entry.trees = decodeWorldTrees(buf);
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
    if (entry) clearMesh(entry);
    loaded.delete(name);
  }

  function rebuildAll() {
    ensureTemplate();
    for (const entry of loaded.values()) {
      queueBuild(entry);
    }
  }

  return {
    setMap(next: FieldMap | undefined, nextScenery: SceneryDetail, nextSeason: Season) {
      const sameMap = next === map;
      scenery = nextScenery;
      season = nextSeason;
      ensureTemplate();
      if (sameMap) {
        rebuildAll();
        wait = 0;
        return;
      }
      for (const name of [...loaded.keys()]) drop(name);
      map = next?.origin ? next : undefined;
      paving = map ? map.structures.filter((s) => s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron') : [];
      terrainSkip = map?.terrain ? terrainReach(map.terrain) : 0;
      // Until the file says where its trees are (setSkip): 1 km round the pilot, as geodata plants them.
      treeSkip = map?.treeFile
        ? { x0: map.pilot[0] - 1000, z0: map.pilot[2] - 1000, x1: map.pilot[0] + 1000, z1: map.pilot[2] + 1000 } : undefined;
      wait = 0;
    },
    /** Where the place's own trees stand, once their file has loaded; undefined: it has none. */
    setSkip(box: TreeBox | undefined) {
      if (sameBox(box, treeSkip)) return;
      treeSkip = box;
      wait = 0;
    },
    setSeason(next: Season) {
      if (season === next) return;
      season = next;
      for (const entry of loaded.values()) {
        if (!entry.mesh || !entry.summer || !entry.autumn) continue;
        entry.mesh.thinInstanceSetBuffer('tint', new Float32Array(season === 'autumn' ? entry.autumn : entry.summer), 4, false);
      }
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      for (const entry of loaded.values()) entry.mesh?.setEnabled(on);
      version++;
    },
    /** What casts the scenery's shadows (sceneryShade.ts): the tiles' trees, on High and Ultra. */
    casters(): Mesh[] {
      if (!enabled) return [];
      const all: Mesh[] = [];
      for (const entry of loaded.values()) if (entry.casters) all.push(...entry.casters);
      return all;
    },
    /** Another number whenever casters() changes. */
    get version() { return version; },
    update(dt: number, x: number, z: number) {
      if (!map || !enabled || !template) return;
      clock += dt;
      if ((wait -= dt) > 0) return;
      wait = EVERY;
      const reach = PRESET[scenery].reach;
      const wanted = worldTreeTilesAround(map.origin!, x, z, reach, WORLD_TREE_ZOOM);
      const active = new Set<string>();
      for (const tile of wanted) {
        const name = tileName(tile);
        active.add(name);
        const entry = loaded.get(name);
        if (!entry) {
          // Only fetch z14 world trees once ground exists under the tile (avoids 404s on unbaked regions).
          if (hasGroundFor(tile)) load(tile);
        } else {
          entry.used = clock;
          queueBuild(entry);
          entry.mesh?.setEnabled(enabled);
        }
      }
      for (const [name, entry] of loaded) {
        if (!active.has(name)) entry.mesh?.setEnabled(false);
      }
      if (loaded.size > KEEP) {
        const old = [...loaded.entries()].filter(([name]) => !active.has(name)).sort((a, b) => a[1].used - b[1].used);
        for (const [name] of old.slice(0, loaded.size - KEEP)) drop(name);
      }
    },
    dispose() {
      disposed = true;
      for (const name of [...loaded.keys()]) drop(name);
      disposeTemplate();
      casterTemplates?.dispose();
      casterTemplates = undefined;
      impostors?.impostor.dispose();
      impostors?.impostorNormal.dispose();
      impostors = undefined;
    },
  };
}
