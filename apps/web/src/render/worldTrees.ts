// Distant forests streamed on the shared Web Mercator z14 grid (core worldTrees.ts, baked by
// geodata: pnpm world-trees / build-place --world -> tiles/trees/14/x/y.bin).
//
// Each z14 tile (~1.8 km square) is drawn as ONE thin-instanced impostor mesh positioned at the
// tile's centre (per-tile local origin, float32-safe under floating origin), drawn by cells of it
// (treeCells.ts). Trees inside the
// POI's own dense trees.bin reach or on runways/aprons are skipped so there is zero overlap.
// On High and Ultra each tile also has a mesh per kind that only casts the scenery's shadows
// (vegetation.ts createWorldTreeCasters, sceneryShade.ts), never drawn by a camera.
import { setBatched } from './batch';
import { copyOf, freezeStill, instances } from './tiles';
import { asBuilt } from './treeOrder';
import { createTreeBatches } from './treeBatch';
import { cutTrees, setCells } from './treeCells';
import { byModel, standingTree, TreeTile } from './treeTile';
import { LOOKS, lookOf } from './worldTreeLook';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { tilesKept } from '@f-light/core/device';
import { heightAt, treeShown, waterAt, type FieldMap, type Structure } from '@f-light/core/map';
import type { SceneryDetail, Season } from '@f-light/core/settings';
import { terrainReach } from '@f-light/core/terrain';
import { tileName, tileRect, type TileKey } from '@f-light/core/worldTiles';
import { inMouth } from '@f-light/core/tunnels';
import { STREAMED_REACH } from '@f-light/core/startTiles';
import { WORLD_TREE_ZOOM, worldTree, WorldTreeTile, worldTreeTilesAround } from '@f-light/core/worldTrees';
import { memoryRoom } from '../platform/device';
import { reportMissing } from '../platform/errors';
import { Footing, type BuildQueue } from './buildQueue';
import { fetchTileFile, groundUnder, isDue, later, onPaving, pavingOf, type Asked, type Clearance } from './worldFiles';
import { createWorldImpostorTemplate, createWorldTreeCasters, loadTreeImpostors, type TreeImpostors } from './vegetation';

/** Seconds between checking wanted tree tiles around the camera. */
const EVERY = 0.5;
/** Maximum cached z14 tree tiles, fewer with little memory (core tilesKept), before least-recently-used tiles are evicted. */
const KEEP = 64;
const ROOM = memoryRoom();
/** So many trees are worked out at a time (buildQueue.ts Job). */
const STEP = 100;
/** No trees this near paving: past a runway's ends, beside it, round the rest (m). */
const CLEAR: Clearance = { ends: 60, sides: 25, other: 12 };

/** casts: whether the trees cast the scenery's shadows (as the map's trees do there). */
const PRESET: Record<SceneryDetail, { reach: number; share: number; casts: boolean }> = {
  low: { reach: STREAMED_REACH.trees.low, share: 0.45, casts: false },
  medium: { reach: STREAMED_REACH.trees.medium, share: 0.75, casts: false },
  high: { reach: STREAMED_REACH.trees.high, share: 1.0, casts: true },
  ultra: { reach: STREAMED_REACH.trees.ultra, share: 1.0, casts: true },
};

/** A square of ground, x and z in the map's frame (m). */
export interface TreeBox { x0: number; z0: number; x1: number; z1: number }
const sameBox = (a: TreeBox | undefined, b: TreeBox | undefined) => a === b
  || (!!a && !!b && a.x0 === b.x0 && a.z0 === b.z0 && a.x1 === b.x1 && a.z1 === b.z1);

/** How long a tile of the graphics before stays for what replaces it to be drawn, s: none of it may be in view. */
const KEPT = 5;

/** Planted again where the ground has moved more than this, m. */
const MOVED = 0.1;

/** The picture all tiles are copies of, for one detail of the scenery: a shader of its own, and what draws them. */
interface Template { quad: Mesh; material: StandardMaterial; batches: ReturnType<typeof createTreeBatches>; scenery: SceneryDetail }

interface TileEntry extends Asked {
  tile: TileKey;
  status: 'loading' | 'ready' | 'missing';
  trees?: WorldTreeTile;
  mesh?: Mesh;
  /** What its mesh is drawn with. */
  template?: Template;
  /** Its mesh of other graphics, in sight until the new one can be drawn. */
  before?: { mesh: Mesh; template: Template; until: number };
  /** Per kind with trees here: the shadows' (casts). */
  casters?: Mesh[];
  summer?: ArrayLike<number>;
  autumn?: ArrayLike<number>;
  builtScenery?: SceneryDetail;
  builtSkip?: TreeBox;
  footing?: Footing;
  builtSurfaceRev?: number;
  used: number;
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
  let template: Template | undefined;
  /** Those of the graphics before, as long as a tile is drawn with them. */
  let others: Template[] = [];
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

  function disposeTemplate({ quad, material, batches }: Template) {
    batches.dispose();
    quad.dispose(false, false);
    material.dispose(false, false); // keep impostors textures alive across scenery changes
  }

  function ensureTemplate() {
    if (!impostors) return;
    if (template?.scenery === scenery) return;
    if (template) others.push(template); // its tiles stay until they are built again
    const back = others.find((t) => t.scenery === scenery);
    others = others.filter((t) => t !== back);
    template = back ?? { ...createWorldImpostorTemplate(scene, impostors, PRESET[scenery].reach, scenery === 'high' || scenery === 'ultra'), batches: createTreeBatches(scene), scenery };
  }

  function clearBefore(entry: TileEntry) {
    entry.before?.mesh.dispose();
    entry.before = undefined;
  }

  /** Lets go of what the graphics before drew, once the new can be drawn. */
  function letGo() {
    if (!others.length) return;
    const used = new Set<Template>();
    for (const entry of loaded.values()) {
      if (entry.before && (entry.template?.batches.drawn || clock > entry.before.until || !entry.before.mesh.isEnabled(false))) clearBefore(entry);
      if (entry.before) used.add(entry.before.template);
      // Out of reach now: built when it is within it again.
      if (entry.template && entry.template !== template && !entry.mesh?.isEnabled(false)) clearMesh(entry);
      if (entry.template) used.add(entry.template);
    }
    for (const other of others) if (!used.has(other)) disposeTemplate(other);
    others = others.filter((other) => used.has(other));
  }

  function clearMesh(entry: TileEntry) {
    clearBefore(entry);
    entry.mesh?.dispose();
    entry.mesh = undefined;
    entry.template = undefined;
    if (entry.casters) {
      for (const mesh of entry.casters) mesh.dispose(false, false);
      entry.casters = undefined;
      version++;
    }
    entry.summer = undefined;
    entry.autumn = undefined;
    entry.builtScenery = undefined;
    entry.builtSkip = undefined;
    entry.footing = undefined;
    entry.builtSurfaceRev = undefined;
  }

  function* buildTileMesh(entry: TileEntry) {
    if (!map?.origin || !template || !impostors || !entry.trees) return;
    if (!groundUnder(map, terrainSkip, entry.tile)) return;
    const { forest } = impostors, like = template, forScenery = scenery, forSkip = treeSkip, surface = map.world?.surfaceRevision(tileName(entry.tile)) ?? 0;

    const { share } = PRESET[scenery];
    const r = tileRect(map.origin, entry.tile);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const width = r.x1 - r.x0, depth = r.z1 - r.z0;
    /** Built anew, or gone. */
    const isGone = () => map !== forMap || template !== like || scenery !== forScenery || loaded.get(tileName(entry.tile)) !== entry;
    const planted = TreeTile.take(LOOKS.length), tree = standingTree(LOOKS.length);
    const seedBase = entry.tile.x * 31 + entry.tile.y * 97;
    const forMap = map, { trees: all } = entry, footing = new Footing(map.world?.chunksIn(r) ?? [], (x, z) => heightAt(forMap, x, z), all.length);
    const bores = map.world?.bores ?? [], t = worldTree();

    const plant = (i: number) => {
      all.read(i, t);
      const x = r.x0 + t.u * width;
      const z = r.z0 + t.v * depth;
      // Skip trees inside the POI's own dense trees.bin square or on runways/taxiways/aprons.
      if (forSkip && x > forSkip.x0 && x < forSkip.x1 && z > forSkip.z0 && z < forSkip.z1) return;
      if (paving.length && onPaving(paving, x, z, CLEAR)) return;
      // The map's own water may come from other data than the tiles'.
      if (forMap.water && waterAt(forMap.water, x, z)) return;
      if (forMap.world?.surfaceAt(x, z, 6) || (bores.length && inMouth(bores, x, z))) return;

      const ground = footing.heightAt(x, z);
      lookOf(t, seedBase + i, forest, tree);
      // Local offset relative to the tile's centre (cx, 0, cz) for float32 floating-origin precision.
      planted.add(tree, x - cx, ground, z - cz);
    };
    // Cell by cell (treeCells.ts), each tree as it would be in any order: its look and whether it shows are by its number.
    let shown = 0;
    const order = new Uint32Array(all.length);
    for (let i = 0; i < all.length; i++) if (share === 1 || treeShown(i, share)) order[shown++] = i;
    const cells = yield* cutTrees(order.subarray(0, shown), (i, axis) => { const { u, v } = all.read(i, t); return axis ? v : u; }), ends: number[] = [];
    if (isGone()) return;
    for (let i = 0, cell = 0; i < shown; i++) {
      plant(order[i]);
      if (i + 1 === cells[cell]) { ends.push(planted.size); cell++; }
      if (i % STEP < STEP - 1) continue;
      yield;
      if (isGone()) return;
    }

    // Its meshes a step each, all hidden until the last one: made at once, a thick forest's tile held a frame for as long as several.
    const trees = planted.done(), [summer, autumn] = trees.tints, made: Mesh[] = [];
    /** One of its meshes: this one's copies, where they stand. */
    const make = (source: Mesh, name: string, matrices: ArrayLike<number>, ends: readonly number[]) => {
      const mesh = copyOf(source, `${name}@${tileName(entry.tile)}`);
      made.push(mesh);
      mesh.setEnabled(false);
      mesh.isPickable = false;
      mesh.receiveShadows = false;
      mesh.position.set(cx, 0, cz);
      instances(mesh, matrices as Float32Array);
      freezeStill(mesh);
      setCells(mesh, matrices as Float32Array, ends, source);
      return mesh;
    };
    let mesh: Mesh | undefined, casters: Mesh[] | undefined, whole = false;
    const paint = (on: Mesh, look: Season) => { on.thinInstanceSetBuffer('tint', new Float32Array(look === 'autumn' ? autumn : summer), 4, false); };
    const painted = season;
    try {
      if (trees.count) {
        yield;
        if (isGone()) return;
        mesh = make(like.quad, 'worldTrees', trees.matrices, ends);
        paint(mesh, painted);
        yield;
        if (isGone()) return;
        if (PRESET[scenery].casts && casterTemplates) {
          const { meshes } = casterTemplates, lists = byModel(trees, meshes.length, ends);
          casters = [];
          for (const [k, { matrices, ends: own }] of lists.entries()) {
            if (!matrices.length) continue;
            yield;
            if (isGone()) return;
            const caster = make(meshes[k], meshes[k].name, matrices, own);
            setBatched(caster);
            casters.push(caster);
          }
        }
      }
      whole = true;
    } finally {
      if (!whole) for (const one of made) one.dispose();
    }

    // In sight until this one is: what was there, or if that never came to be drawn either, what was before it.
    const { before } = entry, was = before ?? (entry.mesh && entry.template && entry.template !== like ? { mesh: entry.mesh, template: entry.template, until: 0 } : undefined);
    if (mesh && was && !like.batches.drawn) {
      entry.before = undefined;
      if (!before) entry.mesh = undefined;
      clearMesh(entry);
      entry.before = { ...was, until: clock + KEPT };
    } else clearMesh(entry);
    entry.builtScenery = scenery;
    entry.builtSkip = forSkip;
    entry.footing = footing;
    entry.builtSurfaceRev = surface;
    if (!mesh) return;
    if (season !== painted) paint(mesh, season);
    mesh.setEnabled(enabled);
    like.batches.add(mesh, 'worldTrees');
    entry.mesh = mesh;
    entry.template = like;
    entry.summer = summer;
    entry.autumn = autumn;
    if (casters) {
      entry.casters = casters;
      version++;
    }
  }

  /** Whether it was never built, or what it was built for has changed since. */
  const outdated = (entry: TileEntry) => entry.status === 'ready' && (
    entry.builtScenery !== scenery
    || !sameBox(entry.builtSkip, treeSkip)
    || entry.builtSurfaceRev !== (map?.world?.surfaceRevision(tileName(entry.tile)) ?? 0)
    || !entry.footing || !!map && entry.footing.isLeft(map.world?.chunksIn(tileRect(map.origin!, entry.tile)) ?? [], (x, z) => heightAt(map!, x, z), MOVED));

  function queueBuild(entry: TileEntry) {
    if (outdated(entry)) builds.add(entry, function* () { if (loaded.get(tileName(entry.tile)) === entry && outdated(entry)) yield* buildTileMesh(entry); });
  }

  function load(tile: TileKey) {
    const name = tileName(tile), forMap = map!;
    const entry: TileEntry = { tile, status: 'loading', used: clock };
    loaded.set(name, entry);
    void fetchTileFile('trees', name)
      .then((buf) => {
        if (map !== forMap || loaded.get(name) !== entry) return;
        if (!buf) {
          entry.status = 'missing';
          return;
        }
        try {
          entry.trees = new WorldTreeTile(buf);
          entry.status = 'ready';
          queueBuild(entry);
        } catch {
          entry.status = 'missing';
        }
      })
      .catch(() => {
        entry.status = 'missing';
        entry.again = later(clock);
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
      paving = pavingOf(map);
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
        asBuilt(entry.mesh);
      }
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      for (const entry of loaded.values()) {
        entry.mesh?.setEnabled(on);
        entry.before?.mesh.setEnabled(on);
      }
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
      letGo();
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
        if (!entry || isDue(entry, clock)) {
          // Only fetch z14 world trees once ground exists under the tile (avoids 404s on unbaked regions).
          if (groundUnder(map, terrainSkip, tile)) load(tile);
        } else {
          entry.used = clock;
          queueBuild(entry);
          entry.mesh?.setEnabled(enabled);
        }
      }
      for (const [name, entry] of loaded) {
        if (active.has(name)) continue;
        entry.mesh?.setEnabled(false);
        entry.before?.mesh.setEnabled(false);
      }
      const most = tilesKept(KEEP, ROOM, active.size);
      if (loaded.size > most) {
        const old = [...loaded.entries()].filter(([name]) => !active.has(name)).sort((a, b) => a[1].used - b[1].used);
        for (const [name] of old.slice(0, loaded.size - most)) drop(name);
      }
    },
    dispose() {
      disposed = true;
      for (const name of [...loaded.keys()]) drop(name);
      for (const one of [...others, ...template ? [template] : []]) disposeTemplate(one);
      others = [];
      template = undefined;
      casterTemplates?.dispose();
      casterTemplates = undefined;
      impostors?.impostor.dispose();
      impostors?.impostorNormal.dispose();
      impostors = undefined;
    },
  };
}
