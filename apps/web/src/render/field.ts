// The scenery of a field map (core map.ts): ground with its hills, structures,
// landmarks and trees. Built once and never moved. Performance: each mesh is a draw call
// per camera, so repeated objects are thin instances of one mesh (one draw call for all),
// and everything is frozen in place. Houses and trees, by the thousand, are in square tiles
// instead: a camera skips the tiles out of its sight, and those beyond the scenery's reach.
import type { Material } from '@babylonjs/core/Materials/material';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Scene } from '@babylonjs/core/scene';
import { cityOf, cityZones } from '@f-light/core/cityModels';
import {
  heightAt, localToGeo, withTerrain, type FieldMap, type Structure,
} from '@f-light/core/map';
import { isBuildingKind, withBuildings, type BuildingRow } from '@f-light/core/buildings';
import { reportMissing } from '../platform/errors';
import { keptMaps } from '../platform/keptMaps';
import { placeFetch } from '../platform/placeFiles';
import { WORLD_BUILDING_ZOOM } from '@f-light/core/worldBuildings';
import { tileOf } from '@f-light/core/worldTiles';
import { airfieldModel, HANGAR } from '@f-light/core/model/airfield';
import { modelMeshes } from '@f-light/core/model/mesh';
import type { Season, SceneryDetail } from '@f-light/core/settings';
import { detailGround } from './groundDetail';
import { GRASS, groundMaterial, type WorldBaseTexture } from './groundMaterial';
import { setBack } from './groundOffset';
import { receiveShade, type Casters } from './sceneryShade';
import { inSlices } from './slices';
import { readTerrain, terrainMeshes } from './terrain';
import { createMeshLists, watchMeshes } from './meshLists';
import type { Hidden } from './cockpitCover';
import type { Curve } from './treeFocus';
import { paintOf, wholeAt } from './buildingPaint';
import { wallLot } from './facades';
import { Houses, houseMaterial, type House } from './houses';
import { freezeStill, instances, levelDistance, TILE } from './tiles';
import { disposeTrees, loadTreeFile, loadTrees, plantTrees, type Planted } from './vegetation';
import type { TreeBox } from './worldTrees';
import { createMapObjects, paintedMesh } from './mapObjects';
import { buildRunwayOverlay } from './runwayOverlay';
import { createTreeBatches, isSkipped } from './treeBatch';
import { createBatch, isBatched, isDrawnLate, setBatched } from './batch';
import { createPool } from './pool';
import type { BuildQueue } from './buildQueue';
import { appendRibbon, createLines, slabTop, type GroundPart } from './onGround';
import { createStreets } from './streets';
import { SIDE, thinLines } from './thinLines';
import type { WorldWater } from './worldWater';


/** Fetched here for the physics too (App.vue). */
export { loadTreeFile };

type Paint = (name: string, r: number, g: number, b: number) => StandardMaterial;

/** Ground size and the spacing of its grid, in metres: hills need vertices to bend. */
const GROUND = 14000;
const CELL = 100;
/** Where the map has bumps, a cell is cut this many times each way: 1.25 m, for mounds a few metres wide. */
const CUTS = 80;

/**
 * Drawn in front of what lies in the same plane or a few centimetres behind it: a depth
 * bias. The depth range is 5 cm to 12 km, so far away a depth step is several centimetres
 * and such surfaces would flicker in and out.
 */
export function inFront(material: Material) {
  material.zOffset = -1;
  material.zOffsetUnits = -4;
}

/**
 * Per scenery detail: the share of trees drawn far away; how near the camera or the aircraft
 * every tree is drawn (dense: a tile of the others shows while a part of it is this near);
 * how far tiles of houses show (at least: a tile shows while its centre is within reach plus
 * half its diagonal); and how far trees do: they fade out over the last part of it
 * (`vegetation.ts`, BAND), so no tile's edge shows. Every tree is solid on every device (App.vue), so every one that
 * can be flown into is drawn. See docs/TREES.md.
 */
const SCENERY: Record<SceneryDetail, { trees: number; dense: number; reach: number; treeReach: number }> = {
  low: { trees: 0.3, dense: 300, reach: 900, treeReach: 900 },
  medium: { trees: 0.55, dense: 500, reach: 1500, treeReach: 1500 },
  high: { trees: 1, dense: Infinity, reach: Infinity, treeReach: 2500 },
  ultra: { trees: 1, dense: Infinity, reach: Infinity, treeReach: 5000 },
};
/** The tree tiles are shown or hidden again once the camera or the aircraft has moved this far, m. */
const MOVED = 10;

/** So many houses at a time are gathered for a tile's mesh, about 1 ms on a slow phone. */
const HOUSES = 50;

const FLAT_ROOF = [0.38, 0.37, 0.36] as const;

/**
 * The map's structures, one draw call per part: runways with centre-line dashes (or the
 * photo's markings), taxiways, aprons; and hangars, buildings and houses with the roofs they
 * have in the physics, all of one material. Each stands from just below the ground to its top,
 * where the physics puts its surface; a pitched roof rises from its top (eaves) to its ridge.
 * photo: the ground's material when it shows aerial photos, which then show on paving too.
 * Houses are in tiles that show within reach; hangars and large flat buildings show from anywhere. walled: both, for a batch:
 * their meshes have nothing in them until the steps of `walls` are taken, one list of steps for each in the same order.
 */
function buildStructures(scene: Scene, structures: readonly Structure[], paint: Paint, reach: number, scenery: SceneryDetail, photo?: Material) {
  const tinted = houseMaterial(paint('tinted', 1, 1, 1)); // coloured per house
  // Boxes.
  const parts: Record<string, Material> = {
    paving: photo ?? paint('paving', 0.3, 0.3, 0.32),
    asphalt: paint('asphalt', 0.3, 0.3, 0.32),
    concrete: paint('concrete', 0.62, 0.62, 0.6),
    marking: paint('marking', 0.95, 0.95, 0.95),
  };
  inFront(parts.marking); // 3 mm above the runway
  /** The taxiways' yellow lines, flat, and the height of each corner. */
  const lines = createLines(), heights: number[] = [];
  const placed: Record<string, Matrix[]> = Object.fromEntries(Object.keys(parts).map((p) => [p, []]));
  /** What stands on a tile, and the building each is of. */
  interface Walled { x: number; z: number; parts: { s: Structure; kind: Parameters<typeof paintOf>[0]['kind']; whole: ReturnType<typeof wholeAt> }[] }
  const tiles = new Map<string, Walled>();
  let large: Walled | undefined; // hangars, terminals, towers and offices: seen from any distance
  const overlays: Mesh[] = [], hangars: Matrix[] = [], slabs: ReturnType<typeof slabTop>[] = [];
  const BELOW = 0.02; // flat paving sits flush on the ground
  const FOUNDATION = 1.5; // buildings extend below ground so sloped hills never expose gaps
  function houseOf({ s, kind, whole }: Walled['parts'][number]): House {
    const ground = s.ground ?? 0, flat = s.ridge === undefined;
    return {
      x: s.x, z: s.z, heading: s.heading ?? 0, width: s.width, length: s.length, foot: s.top - (s.top - ground + FOUNDATION), ground, top: s.top, ridge: s.ridge, shape: s.roof,
      eave: kind === 'hangar' ? 0.3 : 0.4, doors: s.doors, ...paintOf({ kind, ...whole, flat, walls: s.walls, cover: s.cover, doors: s.doors }, whole.n, wallLot(whole.n, whole.tall), FLAT_ROOF),
    };
  }
  function addSome(houses: Houses, parts: Walled['parts'], from: number) {
    for (let i = from; i < parts.length && i < from + HOUSES; i++) houses.add(houseOf(parts[i]));
  }
  /** Puts them in the mesh, some at a time. */
  function* raise({ x, z, parts }: Walled, mesh: Mesh): Generator<void, void> {
    const houses = new Houses(x, z);
    for (let i = 0; i < parts.length; i += HOUSES) {
      addSome(houses, parts, i);
      yield;
      if (mesh.isDisposed()) return;
    }
    houses.mesh(mesh.name, scene, tinted, pool, mesh);
  }
  const runways = structures.filter((s) => s.kind === 'runway' && s.runway && !s.removed);
  let whole = wholeAt(structures, 0); // the building that the parts are of
  for (const [i, s] of structures.entries()) {
    if (!s.joined) whole = wholeAt(structures, i);
    if (s.removed) continue;
    const turn = Quaternion.RotationAxis(Vector3.Up(), s.heading ?? 0);
    // A part in the structure's own axes: centre (x, y, z) from its footprint's centre.
    const add = (part: string, x: number, y: number, z: number, w: number, h: number, l: number) => {
      const offset = new Vector3(x, y, z).applyRotationQuaternion(turn);
      placed[part].push(Matrix.Compose(new Vector3(w, h, l), turn, offset.addInPlaceFromFloats(s.x, 0, s.z)));
    };
    const paving = s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron';
    const ground = s.ground ?? 0, h = s.top - ground + (paving ? BELOW : FOUNDATION);
    const body = (part: string) => add(part, 0, s.top - h / 2, 0, s.width, h, s.length);
    if (s.kind === 'runway' && s.runway) {
      // Procedural runway overlays render the full pavement and markings (or grass corner
      // markers) directly; skip the duplicate coplanar slab underneath to prevent z-fighting.
      overlays.push(buildRunwayOverlay(scene, runways, overlays.length));
      continue;
    }
    if (paving) slabs.push(slabTop(s));
    if (photo && paving) body('paving'); // markings in the photo
    else if (s.kind === 'runway') {
      body('asphalt');
      // Centre-line dashes: half of every runway width, or of every 4 m on narrow strips.
      const every = Math.max(4, s.width), dash = every / 2, y = s.top - 0.002; // its top 3 mm up: a parked whoop's rings are 1 cm
      for (let z = -s.length / 2 + every; z < s.length / 2 - every / 2; z += every) {
        add('marking', 0, y, z, Math.max(0.15, s.width / 60), 0.01, dash);
      }
    } else if (s.kind === 'taxiway') {
      body('asphalt');
      // Continuous yellow centerline so taxiways read distinctly from runways.
      if (s.length > 1) {
        const along = s.length / 2 - 0.2, x = Math.sin(s.heading ?? 0) * along, z = Math.cos(s.heading ?? 0) * along;
        appendRibbon(lines, [[s.x - x, s.z - z], [s.x + x, s.z + z]], Math.max(0.14, s.width / 45) / 2, 0);
        while (heights.length < lines.corners.length / 2) heights.push(s.top + 0.003);
      }
    } else if (s.kind === 'apron') body('concrete');
    else if (s.kind === 'hangar' && s.ridge === undefined && !s.walls && !s.cover && s.doors?.length === 1) {
      // The library's, its front to the door's side, sized to this one's walls. One whose roof or paints are known is drawn as it is.
      const { side } = s.doors[0], [wide, deep] = side % 2 ? [s.length, s.width] : [s.width, s.length], { width, height, depth } = HANGAR;
      const front = Quaternion.RotationAxis(Vector3.Up(), (s.heading ?? 0) + side * Math.PI / 2);
      hangars.push(Matrix.Compose(new Vector3(wide / width, (s.top - ground) / height, deep / depth), front, new Vector3(s.x, ground, s.z)));
    } else {
      if (s.kind === 'hangar' || (s.kind !== 'house' && s.ridge === undefined)) {
        (large ??= { x: 0, z: 0, parts: [] }).parts.push({ s, kind: s.kind, whole });
        continue;
      }
      const i = Math.floor(s.x / TILE), j = Math.floor(s.z / TILE), key = `${i},${j}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, tile = { x: (i + 0.5) * TILE, z: (j + 0.5) * TILE, parts: [] });
      tile.parts.push({ s, kind: s.kind, whole });
    }
  }
  const meshes: Mesh[] = [...overlays];
  const buildings: Mesh[] = [];
  const houses: Mesh[] = []; // the tiles among them
  const pool = createPool(scene), walls: (() => Generator<void, void>)[] = [];
  const used = new Set<Material>();
  for (const [name, material] of Object.entries(parts)) {
    const matrices = placed[name];
    if (!matrices.length) continue;
    const mesh = MeshBuilder.CreateBox(name, { size: 1 }, scene);
    mesh.material = material;
    used.add(material);
    instances(mesh, matrices);
    meshes.push(mesh);
  }
  if (heights.length) {
    const mesh = new Mesh('taxiLine', scene), data = new VertexData(), material = paint('taxiLine', 0.92, 0.74, 0.14);
    data.positions = heights.flatMap((y, i) => [lines.corners[2 * i], y, lines.corners[2 * i + 1]]);
    data.normals = heights.flatMap(() => [0, 1, 0]);
    data.indices = lines.indices;
    data.applyToMesh(mesh);
    mesh.setVerticesData(SIDE, lines.sides, false, 3);
    mesh.alphaIndex = 1; // after the streets, before all else seen through
    inFront(material); // 3 mm above taxiways
    thinLines(material);
    mesh.material = material;
    meshes.push(mesh);
  }
  if (hangars.length) {
    const model = airfieldModel('hangar'), mesh = paintedMesh(scene, 'hangars', model, modelMeshes(model, scenery), paint('hangars', 1, 1, 1));
    instances(mesh, hangars);
    meshes.push(mesh);
    buildings.push(mesh);
  }
  const walledMesh = (name: string, of: Walled) => {
    const mesh = new Mesh(name, scene);
    mesh.material = tinted;
    walls.push(() => raise(of, mesh));
    return mesh;
  };
  for (const [key, tile] of tiles) houses.push(walledMesh(`houses@${key}`, tile));
  const walled = large ? [...houses, walledMesh('buildings', large)] : houses;
  meshes.push(...walled);
  buildings.push(...walled);
  if (!walled.length) tinted.dispose();
  // Materials not on this map.
  for (const material of Object.values(parts)) {
    if (!used.has(material) && material !== photo) material.dispose();
  }
  return { all: meshes, buildings, houses, walled, walls, runways: overlays, slabs };
}

const onTerrain = keptMaps.store<Promise<FieldMap>>();
/** A map's buildings file (FieldMap.buildingsFile); none if it fails to load. */
const loadBuildings = (file: string): Promise<BuildingRow[]> => fetch(file).then((r) => r.json()).catch((e: unknown) => {
  reportMissing(`buildings ${file}`, e);
  return [];
});
/**
 * The map on its terrain file (FieldMap.terrainFile) with its buildings (buildingsFile),
 * fetched once while it is kept (keptMaps.ts): the same object every time. The map as it is without a terrain file, or when
 * it fails to load (flat, with hills). meanwhile: what the page does once the ground is being worked out, beside it, or there is none to be.
 */
export function loadTerrain(map: FieldMap, meanwhile?: () => void): Promise<FieldMap> {
  let loaded = map.terrainFile ? onTerrain.get(map.id) : Promise.resolve(map);
  if (loaded) meanwhile?.();
  else {
    loaded = Promise.all([
      placeFetch(map.terrainFile!).then((r) => r.arrayBuffer()),
      map.buildingsFile ? loadBuildings(map.buildingsFile) : [],
    ]).then(async ([file, buildings]) => {
      const coming = readTerrain(file);
      meanwhile?.();
      return withTerrain(withBuildings(map, buildings), await coming);
    });
    loaded.catch(() => onTerrain.delete(map.id)); // try again next time
    onTerrain.set(map.id, map.id, loaded);
  }
  return loaded.catch((e: unknown) => {
    reportMissing(`terrain ${map.terrainFile}`, e);
    return map;
  });
}

export interface Field {
  /** What casts shadows: the buildings and trees shown, and how far they are drawn. */
  casters(): Casters;
  /** The trees' meshes (a part and tile each); grows as trees load. */
  readonly trees: readonly Mesh[];
  /** Whether its trees are planted too, or could not be, and the streets in sight painted: both come last. */
  readonly whole: boolean;
  /** Whether all its own ground and houses are there. */
  readonly stands: boolean;
  /** Another number whenever the casters change, no two fields' the same. */
  readonly version: number;
  /** Whether mesh is a tile of trees, houses or streets with no part within reach (level metres) of (x, z). */
  tileBeyond(mesh: AbstractMesh, x: number, z: number, reach: number): boolean;
  /** The map's own ground and the paving over it, to lay things on (onGround.ts). */
  readonly ground: readonly GroundPart[];
  /** Whether a mesh is the nearest trees' models, which a camera of pictures only leaves out (nearestTrees.ts). */
  isTreeModel(mesh: AbstractMesh): boolean;
  /**
   * Each frame, with the main camera and the aircraft here: shows every tree near either,
   * past them only the share of the scenery detail. Tiles of trees and houses past their
   * reach from both are disabled, so the scene skips them (thousands, small ones near: their
   * checks cost more than drawing what is in reach); worked out again once either has moved
   * MOVED. curve and hidden: which trees are models (nearestTrees.ts).
   */
  update(eye: Vector3, aircraft: Vector3, camera: Camera, curve?: Curve, hidden?: Hidden): void;
  /** Whether the nearest trees are models by count: only then does update want a shape. */
  readonly modelTrees: boolean;
  /** Shows or hides every tree (developers' readout, treeStats.ts). */
  showTrees(shown: boolean): void;
  /** Shows or hides buildings, houses, and hangars (dev preview). */
  showBuildings(shown: boolean): void;
  /** Shows or hides procedural runway overlays (dev preview). */
  showRunways(shown: boolean): void;
  /** Shows or hides the streets (dev preview). */
  showStreets(shown: boolean): void;
  /** Shows or hides the flat procedural ground plane (hidden when world terrain tiles cover a basic airport). */
  showFallbackGround(shown: boolean): void;
  /** Draws these objects and roads in place of the ones on the map, leaving the rest as it is. */
  setObjects(objects: FieldMap['objects']): void;
  /** Draws the buildings again: the scenery took others of them away (core buildings.ts, takeAway). */
  setBuildings(structures: FieldMap['structures']): void;
  /** Recolours the trees. */
  setSeason(season: Season): void;
  /** Removes the scenery, materials included. */
  dispose(): void;
}

/** Without the buildings on a city's tiles: worldBuildings.ts draws those, the city's own model of them where it is there. */
function withoutCity(map: FieldMap, structures: readonly Structure[]): readonly Structure[] {
  const { origin } = map;
  if (!origin || !cityZones(origin, 20_000).length) return structures;
  let left = false;
  return structures.map((s) => {
    if (!isBuildingKind(s.kind)) return s;
    if (!s.joined) { const [lat, lon] = localToGeo(origin, s.x, s.z); left = !!cityOf(tileOf(lat, lon, WORLD_BUILDING_ZOOM)); }
    return left ? { ...s, removed: true } : s;
  });
}

/** The last field's version. */
let versions = 0;

/** The made-up ground (heightAt), one mesh: a coarse grid, its cells with bumps cut finer. */
function groundMesh(scene: Scene, map: FieldMap): Mesh {
  const positions: number[] = [], indices: number[] = [], normals: number[] = [];
  /** cells x cells quads from x, z, those `skip` names left out. */
  const grid = (x0: number, z0: number, size: number, cells: number, skip?: (x: number, z: number) => boolean) => {
    const first = positions.length / 3, step = size / cells;
    for (let j = 0; j <= cells; j++) {
      for (let i = 0; i <= cells; i++) {
        const x = x0 + i * step, z = z0 + j * step;
        positions.push(x, heightAt(map, x, z), z);
      }
    }
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        if (skip?.(x0 + i * step, z0 + j * step)) continue;
        const a = first + j * (cells + 1) + i, b = a + cells + 1;
        indices.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
  };
  const bumpy = (x: number, z: number) => !!map.bumps?.some((b) =>
    b.x + b.radius > x && b.x - b.radius < x + CELL && b.z + b.radius > z && b.z - b.radius < z + CELL);
  grid(-GROUND / 2, -GROUND / 2, GROUND, GROUND / CELL, map.bumps && bumpy);
  if (map.bumps) {
    for (let z = -GROUND / 2; z < GROUND / 2; z += CELL) {
      for (let x = -GROUND / 2; x < GROUND / 2; x += CELL) if (bumpy(x, z)) grid(x, z, CELL, CUTS);
    }
  }
  VertexData.ComputeNormals(positions, indices, normals);
  const mesh = new Mesh('ground', scene);
  Object.assign(new VertexData(), { positions, indices, normals }).applyToMesh(mesh);
  return mesh;
}

/** The paving's paints, and how strongly its stones show: asphalt's more than smooth concrete's. */
const PAVED: Partial<Record<string, number>> = { asphalt: 1, 'kart-asphalt': 1.2, concrete: 0.45, path: 0.5 };

/**
 * Builds the map's scenery, with this much detail, its trees coloured for the season. inPieces: the blocks of its ground and the
 * tiles of its houses come in the frames after this one, as `builds` has time (stands), for where something covers the view until then.
 */
export function buildField(
  scene: Scene,
  map: FieldMap,
  paint: Paint,
  scenery: SceneryDetail,
  season: Season,
  water: WorldWater,
  worldBase?: WorldBaseTexture,
  onTreeBox?: (box: TreeBox | undefined) => void,
  builds?: BuildQueue,
  inPieces = false,
): Field {
  const meshes: Mesh[] = [];
  const { trees: share, dense, reach, treeReach } = SCENERY[scenery];

  const photo = map.imagery?.length || worldBase
    ? groundMaterial(
      scene, map.imagery ?? [], GRASS, map.origin ? -map.origin.elevation : -Infinity, water,
      scenery === 'ultra', worldBase, // on High the walls' pattern cost a phone 9-17 % of its frames at the canyon
    )
    : undefined;
  const groundPaint = photo ?? (() => {
    const g = paint('grass', GRASS.r, GRASS.g, GRASS.b);
    setBack(g, 2.5, 36);
    detailGround(g, scenery, 'grass');
    return g;
  })();
  let fallbackGround: Mesh | undefined;
  const blocks = map.terrain ? terrainMeshes(scene, map.terrain, groundPaint, builds) : [], terrain = blocks.map(({ mesh }) => mesh), parts = blocks.map(({ part }) => part);
  if (map.terrain) meshes.push(...terrain);
  else {
    // Ground: flat inside the field, hills beyond (heightAt), lit by recomputed normals.
    const ground = groundMesh(scene, map);
    ground.material = groundPaint;
    fallbackGround = ground;
    meshes.push(ground);
  }

  let builtStructures = buildStructures(scene, withoutCity(map, map.structures), paint, reach, scenery, photo);
  const authored = createMapObjects(scene, scenery, paint);
  /** How many blocks of the ground and tiles of houses are still to come: each has its mesh already, with nothing in it. */
  let coming = 0;
  /** What casts shadows: the map's own buildings, and the objects placed on it. */
  const buildings = () => [...(coming ? builtStructures.buildings.filter((m) => m.geometry) : builtStructures.buildings), ...authored.meshes];
  // The trees that cast the scenery's shadows: never drawn by a camera (vegetation.ts Planted.casters).
  const treeCasters: Mesh[] = [];

  // The perimeter is drawn by boundary.ts, at the active view's.
  const trees: Mesh[] = [], reaches = new Map<Mesh, number>();
  // As their own limit (tiles.ts), from the tile's centre: its nearest part is never farther.
  if (reach !== Infinity) for (const mesh of builtStructures.houses) reaches.set(mesh, reach + TILE * 0.71);
  // Where the camera and the aircraft were when the tree tiles were last shown or hidden.
  const lastEye = new Vector3(Infinity, 0, 0), lastAircraft = new Vector3(Infinity, 0, 0);
  let treesShown = true, buildingsShown = true, version = ++versions;
  // The tiles' boxes, which never move: asking each mesh for its own took 12 ms a pass on a slow processor.
  interface Box { tree: boolean; near: boolean; far: number; x0: number; z0: number; x1: number; z1: number }
  const boxes = new Map<Mesh, Box>(), nearOnes = new Set<Mesh>();
  /** Level distance from p to the box, squared, m. */
  const apart = (b: Box, { x, z }: Vector3) => {
    const dx = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0, dz = z < b.z0 ? b.z0 - z : z > b.z1 ? z - b.z1 : 0;
    return dx * dx + dz * dz;
  };
  // What the scene looks through for each camera every frame: every mesh but the tiles
  // out of reach. Babylon does some work for every candidate, disabled or not, before it
  // skips it: thousands of tiles cost milliseconds a frame on a phone.
  const lists = createMeshLists(), watch = watchMeshes(scene, lists);
  /** stale: a mesh in the lists was shown or hidden; treesStale: a tree tile was, which only its batch has to know. */
  let stale = true, treesStale = true;
  const laidOn = [...parts, ...builtStructures.slabs];
  const streets = createStreets(scene, map, parts.length ? laidOn : parts, scenery);
  const candidates = scene.getActiveMeshCandidates = () => {
    if (treesStale) {
      treeBatches.look();
      treesStale = false;
    }
    if (watch.changed() || stale) {
      let looked = scene.meshes.filter((m) => !isBatched(m) && (!(m instanceof Mesh && reaches.has(m)) || m.isEnabled(false)));
      const late = looked.filter(isDrawnLate);
      if (late.length) looked = [...looked.filter((m) => !isDrawnLate(m)), ...late];
      // Held against the camera by the box around them, not only the ball: a street or a taxiway fills little of that.
      for (const mesh of looked) if (mesh.isWorldMatrixFrozen) mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_STANDARD;
      lists.fill(looked, scene.meshes);
      stale = false;
    }
    return lists.of(scene.activeCamera);
  };
  const treeBatches = createTreeBatches(scene), shapeOf = (tile: Mesh) => tile.name.slice(0, tile.name.indexOf('@')); // as tiles.ts calls them
  const isTree = new Set<AbstractMesh>(), isHouse = new Set<AbstractMesh>(builtStructures.houses);
  meshes.push(...builtStructures.all);
  const forests: { show(season: Season): void }[] = [];
  let nearest: Planted['nearest'], toCast: Planted['casters'] | undefined, castersAsked = false;
  /** The first time the scenery's shadows are drawn (sun.ts); they show a moment after the trees. */
  function askCasters() {
    if (castersAsked || !toCast) return;
    castersAsked = true;
    inSlices(toCast.steps(), () => removed).then((made) => {
      if (!made) return;
      for (const mesh of made.meshes) { freezeStill(mesh); setBatched(mesh); }
      meshes.push(...made.meshes);
      treeCasters.push(...made.meshes);
      stale = true;
      version = ++versions;
    }).catch((e: unknown) => { if (!scene.isDisposed) reportMissing('tree shadows', e); });
  }
  const finished = new Set<unknown>();
  /** Ground and scenery that stands still, ready to be drawn; its materials once each. */
  function finish(made: readonly Mesh[], casting: ReadonlySet<unknown>) {
    for (const mesh of made) {
      freezeStill(mesh);
      mesh.receiveShadows = true;
      const material = mesh.material as StandardMaterial;
      if (finished.has(material)) continue;
      finished.add(material);
      const strength = PAVED[material?.name ?? ''];
      if (strength) detailGround(material, scenery, 'paving', strength);
      receiveShade(material, casting.has(material));
    }
  }
  finish(meshes.filter((m) => m.geometry), new Set(builtStructures.buildings.map((m) => m.material)));
  /** Puts a mesh's ground or houses in it, and it in its batch. */
  function* fill(mesh: Mesh, casts: boolean, steps: () => Generator<void, void>, batch: () => void): Generator<void, void> {
    try {
      if (!mesh.isDisposed()) yield* steps();
      if (mesh.isDisposed()) return; // the map was left, or its houses drawn again
      finish([mesh], new Set(casts ? [mesh.material] : []));
      batch();
    } finally {
      if (!--coming) {
        version = ++versions; // the houses cast their shadows from now on
        lastEye.x = Infinity; // the tiles in reach, at the next update
      }
    }
  }
  /**
   * Does this in its turn, or at once: the first of the ground and of the houses too, as its batch takes its place in the drawing
   * order by it, and its shaders are asked for. All the meshes came into the scene before, in the order they always had.
   */
  function inTurn(mesh: Mesh, first: boolean, add: BuildQueue['add'] | undefined, steps: Generator<void, void>) {
    coming++;
    if (inPieces && add && !first) {
      setBatched(mesh); // no camera looks through it meanwhile
      add(mesh, () => steps);
    } else while (!steps.next().done);
  }
  /** The map's own houses and large buildings: drawn as the world's are (worldBuildings.ts). */
  function batchWalled(add?: BuildQueue['add']) {
    const batch = createBatch('houses', scene), tiles = new Set(builtStructures.houses), far = (reach + TILE * 0.71) ** 2;
    const walls = builtStructures.walls.splice(0); // what they hold on to is let go with them
    builtStructures.walled.forEach((mesh, i) => {
      inTurn(mesh, !i, add, fill(mesh, true, walls[i], () => {
        const { centerWorld: middle } = mesh.getBoundingInfo().boundingSphere;
        batch.add(mesh, tiles.has(mesh) ? { pick: (camera, out) => {
          if (Vector3.DistanceSquared(middle, camera.globalPosition) > far || isSkipped(camera, mesh)) out.count = 0;
        } } : {});
      }));
    });
    return batch;
  }
  let walled = batchWalled(builds?.add);
  const ground = createBatch('terrain', scene, { last: true });
  blocks.forEach(({ mesh, make }, i) => {
    let pick: ReturnType<typeof make>;
    inTurn(mesh, !i, builds?.addGround, fill(mesh, false, function* () { pick = make(); }, () => { ground.add(mesh, { pick }); }));
  });
  function setObjects(objects: FieldMap['objects']) {
    const { added: made } = authored.set(objects);
    finish(made, new Set(made.map((m) => m.material)));
    version = ++versions;
    stale = true;
  }
  setObjects(map.objects);
  function setBuildings(structures: FieldMap['structures']) {
    const old = new Set<AbstractMesh>(builtStructures.buildings);
    walled.dispose();
    for (const mesh of builtStructures.buildings) { reaches.delete(mesh); boxes.delete(mesh); isHouse.delete(mesh); }
    meshes.splice(0, meshes.length, ...meshes.filter((m) => !old.has(m)));
    for (const material of new Set(builtStructures.buildings.map((m) => m.material))) material?.dispose(true, true);
    for (const mesh of old) mesh.dispose();
    // The paving stays as it is.
    const { buildings: made, houses, walled: batched, walls } = buildStructures(scene, withoutCity(map, structures).map((s) => (isBuildingKind(s.kind) ? s : { ...s, removed: true })), paint, reach, scenery, photo);
    builtStructures = { ...builtStructures, buildings: made, houses, walled: batched, walls };
    for (const mesh of houses) {
      isHouse.add(mesh);
      if (reach !== Infinity) reaches.set(mesh, reach + TILE * 0.71);
    }
    for (const mesh of made) mesh.setEnabled(buildingsShown);
    meshes.push(...made);
    finish(made.filter((m) => m.geometry), new Set(made.map((m) => m.material)));
    walled = batchWalled();
    version = ++versions;
    stale = true;
    lastEye.x = Infinity; // the tiles in reach, at the next update
  }
  // Trees, the map's and those from a file (FieldMap.treeFile): planted when the file and
  // the models have loaded (none if they fail: the photo still shows the woods).
  let removed = false, whole = false;
  void Promise.all([loadTreeFile(map), loadTrees(scene, scenery)]).then(async ([fromFile, models]) => {
    if (removed) { disposeTrees(models); return; }
    if (onTreeBox) {
      const box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
      for (const t of fromFile) {
        box.x0 = Math.min(box.x0, t.x); box.x1 = Math.max(box.x1, t.x);
        box.z0 = Math.min(box.z0, t.z); box.z1 = Math.max(box.z1, t.z);
      }
      onTreeBox(fromFile.length ? box : undefined);
    }
    const planted = await plantTrees(scene, [...map.trees, ...fromFile], map, share, treeReach, scenery, models, () => removed);
    if (!planted?.meshes.length) disposeTrees(models);
    if (!planted) return;
    for (const mesh of planted.meshes) freezeStill(mesh);
    meshes.push(...planted.meshes);
    toCast = planted.casters;
    version = ++versions;
    trees.push(...planted.meshes);
    for (const mesh of planted.meshes) { isTree.add(mesh); treeBatches.add(mesh, shapeOf(mesh)); }
    for (const mesh of planted.near) nearOnes.add(mesh);
    nearest = planted.nearest;
    nearest?.showAll(treesShown);
    for (const [mesh, far] of planted.reach) reaches.set(mesh, far);
    stale = true;
    lastEye.x = Infinity; // show and hide the new tiles at the next update
    planted.show(season);
    forests.push(planted);
  }).catch((e: unknown) => { if (!scene.isDisposed) reportMissing('trees', e); }).finally(() => { whole = true; });
  return {
    casters() {
      askCasters();
      return { trees: treesShown ? treeCasters : [], buildings: buildingsShown ? buildings() : [], treeReach, reach };
    },
    trees,
    get whole() { return whole && streets?.whole !== false; },
    get stands() { return !coming; },
    get version() { return version; },
    ground: laidOn,
    tileBeyond: (mesh, x, z, reach) => (isTree.has(mesh) || isHouse.has(mesh) || !!streets?.meshes.has(mesh as Mesh)) && levelDistance(mesh, x, z) > reach,
    isTreeModel: (mesh) => !!nearest?.meshes.has(mesh),
    get modelTrees() { return !!nearest; },
    update(eye, aircraft, camera, curve, hidden) {
      nearest?.update(eye, aircraft, camera, curve, hidden);
      const moved = Vector3.DistanceSquared(eye, lastEye) >= MOVED ** 2 || Vector3.DistanceSquared(aircraft, lastAircraft) >= MOVED ** 2;
      if (moved) streets?.look(eye, MOVED);
      streets?.build();
      if (!moved) return;
      lastEye.copyFrom(eye);
      lastAircraft.copyFrom(aircraft);
      if (boxes.size !== reaches.size) {
        for (const [mesh, far] of reaches) {
          if (boxes.has(mesh)) continue;
          const { minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
          boxes.set(mesh, { tree: isTree.has(mesh), near: nearOnes.has(mesh), far: (far + 2 * MOVED) ** 2, x0: min.x, z0: min.z, x1: max.x, z1: max.z }); // either may move MOVED before the next pass
        }
      }
      // Not for...of, which makes a pair in memory for each of a thousand tiles.
      boxes.forEach((box, mesh) => {
        const away = Math.min(apart(box, eye), apart(box, aircraft));
        const shown = (box.tree ? treesShown : buildingsShown) && away <= box.far;
        if (mesh.isEnabled(false) !== shown) {
          mesh.setEnabled(shown);
          if (box.tree) treesStale = true;
          else if (!isBatched(mesh)) stale = true; // only then: making the lists goes through every mesh of the scene
        }
        if (box.near) mesh.isVisible = away <= dense * dense;
      });
    },
    showTrees(shown) {
      treesShown = shown;
      nearest?.showAll(shown);
      version = ++versions;
      treesStale = true;
      lastEye.x = Infinity; // at the next update
    },
    showBuildings(shown) {
      buildingsShown = shown;
      version = ++versions;
      for (const mesh of builtStructures.buildings) mesh.setEnabled(shown); // not the objects placed on the map
      stale = true;
      lastEye.x = Infinity; // the tiles in reach, at the next update
    },
    showRunways(shown) {
      version = ++versions;
      for (const mesh of builtStructures.runways) mesh.setEnabled(shown);
      stale = true;
    },
    showStreets(shown) {
      streets?.show(shown);
      lastEye.x = Infinity; // at the next update
    },
    showFallbackGround(shown) {
      if (!fallbackGround) return;
      fallbackGround.setEnabled(shown);
      stale = true;
    },
    setObjects,
    setBuildings,
    setSeason(next) {
      season = next;
      for (const forest of forests) forest.show(season);
    },
    dispose() {
      removed = true;
      watch.dispose();
      if (scene.getActiveMeshCandidates === candidates) scene.setDefaultCandidateProviders(); // else another field's, built before this one went (scene.ts)
      const materials = new Set([...meshes.map((m) => m.material), ...authored.materials]);
      for (const m of nearest?.materials ?? []) materials.add(m);
      ground.dispose();
      walled.dispose();
      treeBatches.dispose();
      for (const mesh of [...meshes, ...authored.meshes]) mesh.dispose();
      nearest?.dispose();
      streets?.dispose();
      toCast?.dispose();
      for (const m of materials) m?.dispose(true, true);
    },
  };
}
