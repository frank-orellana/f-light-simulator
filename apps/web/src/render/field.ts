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
import { decodeTerrain } from '@f-light/core/terrain';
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
import { prepareTerrain, terrainMeshes } from './terrain';
import { DEFAULT_LAYERS } from './cameras';
import type { Hidden } from './cockpitCover';
import type { Curve } from './treeFocus';
import { facadeOf, wallColour, wallLot } from './facades';
import { Houses, houseMaterial, type House } from './houses';
import { freezeStill, instances, levelDistance, TILE, type CloseUp } from './tiles';
import { disposeTrees, loadTreeFile, loadTrees, plantTrees, type Planted } from './vegetation';
import type { TreeBox } from './worldTrees';
import { createMapObjects, paintedMesh } from './mapObjects';
import { buildRunwayOverlay } from './runwayOverlay';
import { createTreeBatches } from './treeBatch';
import { createBatch, isBatched, isDrawnLate } from './batch';
import type { BuildQueue } from './buildQueue';
import { slabTop, type GroundPart } from './onGround';
import { createStreets } from './streets';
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
/** ms a frame making near trees before they show; those that show already are made at once. */
const CLOSE_UP_MS = 1.5;

/** Four vertical sides of a unit box (no top or bottom face, so roofs never z-fight walls). */
function wallBox(name: string, scene: Scene) {
  const positions = [
    -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5,
    0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5,
    -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5,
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

/** Unit horizontal quad (+Y normal) capping a flat-roofed house at y = 0. */
function flatRoof(name: string, scene: Scene) {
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

/** A unit prism for pitched roofs: x and z -0.5..0.5, y 0..1, ridge along z. slopes or gable ends. */
function prism(name: string, scene: Scene, part: 'slopes' | 'ends') {
  const positions = part === 'slopes'
    ? [-0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5, 0.5, 0, -0.5]
    : [-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, 0, 1, 0.5];
  // Wound like the box's faces, so the outsides are the ones drawn (the insides are culled).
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

/** Repeatable 0..1 from a number, for colours that stay put. */
const pick = (n: number) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };
const ROOFS = [[0.25, 0.25, 0.27], [0.36, 0.3, 0.26], [0.18, 0.18, 0.2], [0.42, 0.42, 0.42]];
const FLAT_ROOF = [0.38, 0.37, 0.36];

/**
 * The map's structures, one draw call per part: runways with centre-line dashes (or the
 * photo's markings), taxiways, aprons, hangars, buildings and houses with flat or pitched
 * roofs. Each stands from just below the ground to its top, where the physics puts its
 * surface; a pitched roof rises from its top (eaves) to its ridge, as in the physics.
 * photo: the ground's material when it shows aerial photos, which then show on paving too.
 * Houses are in tiles that show within reach.
 */
function buildStructures(scene: Scene, structures: readonly Structure[], paint: Paint, reach: number, scenery: SceneryDetail, photo?: Material) {
  const tinted = houseMaterial(paint('tinted', 1, 1, 1)); // coloured per house
  const parts: Record<string, { material: Material; shape: 'box' | 'wallBox' | 'flatRoof' | 'slopes' | 'ends' }> = {
    paving: { material: photo ?? paint('paving', 0.3, 0.3, 0.32), shape: 'box' },
    asphalt: { material: paint('asphalt', 0.3, 0.3, 0.32), shape: 'box' },
    concrete: { material: paint('concrete', 0.62, 0.62, 0.6), shape: 'box' },
    marking: { material: paint('marking', 0.95, 0.95, 0.95), shape: 'box' },
    taxiLine: { material: paint('taxiLine', 0.92, 0.74, 0.14), shape: 'box' },
    hangar: { material: paint('hangarWall', 0.68, 0.72, 0.76), shape: 'wallBox' },
    hangarEnds: { material: paint('hangarEnds', 0.68, 0.72, 0.76), shape: 'ends' },
    hangarRoof: { material: paint('hangarRoof', 0.5, 0.52, 0.55), shape: 'slopes' },
    door: { material: paint('hangarDoor', 0.32, 0.36, 0.42), shape: 'box' },
    roof: { material: paint('roof', 0.4, 0.38, 0.36), shape: 'flatRoof' },
  };
  // Roofs win over wall/gable edges at long distances.
  inFront(parts.roof.material);
  inFront(parts.hangarRoof.material);
  inFront(parts.marking.material); // 3 mm above the runway
  inFront(parts.taxiLine.material); // 3 mm above taxiways
  const placed: Record<string, Matrix[]> = Object.fromEntries(Object.keys(parts).map((p) => [p, []]));
  const tiles = new Map<string, Houses>();
  let large: Houses | undefined; // terminals, towers and offices: seen from any distance
  const overlays: Mesh[] = [], hangars: Matrix[] = [], slabs: ReturnType<typeof slabTop>[] = [];
  const BELOW = 0.02; // flat paving sits flush on the ground
  const FOUNDATION = 1.5; // buildings extend below ground so sloped hills never expose gaps
  let n = 0, area = 0, tall = 0; // the building's number, which its colours go by, the ground all its parts cover and the highest's height
  for (const [i, s] of structures.entries()) {
    if (!s.joined) {
      n = i;
      area = tall = 0;
      for (let j = i; j === i || structures[j]?.joined; j++) {
        area += structures[j].width * structures[j].length;
        tall = Math.max(tall, structures[j].top - (structures[j].ground ?? 0));
      }
    }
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
    /** A pitched roof from the top to the ridge, overhanging by eave metres; its gable ends. */
    const pitched = (slopes: string, ends: string, eave: number) => {
      const rise = s.ridge! - s.top, drop = eave * rise / (s.width / 2); // the slope carried on past the walls
      add(slopes, 0, s.top - drop, 0, s.width + 2 * eave, rise + drop, s.length + 2 * eave);
      add(ends, 0, s.top, 0, s.width, rise, s.length);
    };
    if (s.kind === 'runway' && s.runway) {
      // Procedural runway overlays render the full pavement and markings (or grass corner
      // markers) directly; skip the duplicate coplanar slab underneath to prevent z-fighting.
      overlays.push(buildRunwayOverlay(scene, s, overlays.length));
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
        add('taxiLine', 0, s.top - 0.002, 0, Math.max(0.14, s.width / 45), 0.01, s.length - 0.4);
      }
    } else if (s.kind === 'apron') body('concrete');
    else if (s.kind === 'hangar') {
      if (s.ridge === undefined && s.door !== undefined) {
        // The library's, its front to the door's side, sized to this one's walls.
        const { width, height, depth } = HANGAR, front = Quaternion.RotationAxis(Vector3.Up(), (s.heading ?? 0) + s.door * Math.PI / 2);
        hangars.push(Matrix.Compose(new Vector3(s.length / width, (s.top - ground) / height, s.width / depth), front, new Vector3(s.x, ground, s.z)));
        continue;
      }
      body('hangar');
      if (s.ridge !== undefined) pitched('hangarRoof', 'hangarEnds', 0.3);
      else add('roof', 0, s.top, 0, s.width, 1, s.length);
      if (s.door !== undefined) {
        const doorHeight = (s.top - ground) * 0.75;
        add('door', s.door * (s.width / 2 + 0.03), ground + doorHeight / 2, 0, 0.06, doorHeight, s.length * 0.8);
      }
    } else {
      const flat = s.ridge === undefined, lot = wallLot(n, tall), facade = facadeOf({ kind: s.kind, tall, area, flat }, pick(lot + 0.25));
      const house: House = {
        x: s.x, z: s.z, heading: s.heading ?? 0, width: s.width, length: s.length, foot: s.top - h, ground, top: s.top,
        ridge: s.ridge, eave: 0.4, facade, wall: wallColour(facade, pick(lot)), roof: flat ? FLAT_ROOF : ROOFS[Math.floor(pick(n + 0.5) * ROOFS.length)],
      };
      if (s.kind !== 'house' && flat) {
        (large ??= new Houses(0, 0)).add(house);
        continue;
      }
      const i = Math.floor(s.x / TILE), j = Math.floor(s.z / TILE), key = `${i},${j}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, tile = new Houses((i + 0.5) * TILE, (j + 0.5) * TILE));
      tile.add(house);
    }
  }
  const BUILDING_PARTS = new Set(['hangar', 'hangarEnds', 'hangarRoof', 'door', 'roof']);
  const meshes: Mesh[] = [...overlays];
  const buildings: Mesh[] = [];
  const houses: Mesh[] = []; // the tiles among them
  const used = new Set<Material>();
  for (const [name, part] of Object.entries(parts)) {
    const matrices = placed[name];
    if (!matrices.length) continue;
    const mesh = part.shape === 'box' ? MeshBuilder.CreateBox(name, { size: 1 }, scene)
      : part.shape === 'wallBox' ? wallBox(name, scene)
      : part.shape === 'flatRoof' ? flatRoof(name, scene)
      : prism(name, scene, part.shape);
    mesh.material = part.material;
    used.add(part.material);
    instances(mesh, matrices);
    meshes.push(mesh);
    if (BUILDING_PARTS.has(name)) buildings.push(mesh);
  }
  if (hangars.length) {
    const model = airfieldModel('hangar'), mesh = paintedMesh(scene, 'hangars', model, modelMeshes(model, scenery), paint('hangars', 1, 1, 1));
    instances(mesh, hangars);
    meshes.push(mesh);
    buildings.push(mesh);
  }
  for (const [key, tile] of tiles) {
    const mesh = tile.mesh(`houses@${key}`, scene, tinted);
    if (reach !== Infinity) mesh.addLODLevel(reach + TILE * 0.71, null);
    houses.push(mesh);
  }
  if (large) buildings.push(large.mesh('buildings', scene, tinted));
  meshes.push(...houses, ...(large ? buildings.slice(-1) : []));
  buildings.push(...houses);
  if (!houses.length && !large) tinted.dispose();
  // Materials not on this map.
  for (const material of new Set(Object.values(parts).map((p) => p.material))) {
    if (!used.has(material) && material !== photo) material.dispose();
  }
  return { all: meshes, buildings, houses, runways: overlays, slabs };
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
 * it fails to load (flat, with hills).
 */
export function loadTerrain(map: FieldMap): Promise<FieldMap> {
  if (!map.terrainFile) return Promise.resolve(map);
  let loaded = onTerrain.get(map.id);
  if (!loaded) {
    loaded = Promise.all([
      placeFetch(map.terrainFile).then((r) => r.arrayBuffer()),
      map.buildingsFile ? loadBuildings(map.buildingsFile) : [],
    ]).then(async ([file, buildings]) => {
      const terrain = decodeTerrain(file);
      await prepareTerrain(terrain);
      return withTerrain(withBuildings(map, buildings), terrain);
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
  /** The trees' meshes (a part and tile each); grows as trees load, and changes as the near ones come and go. */
  readonly trees: readonly Mesh[];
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

/** Builds the map's scenery, with this much detail, its trees coloured for the season. */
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
    g.unfreeze();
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
  /** What casts shadows: the map's own buildings, and the objects placed on it. */
  const buildings = () => [...builtStructures.buildings, ...authored.meshes];
  // The trees that cast the scenery's shadows: never drawn by a camera (vegetation.ts Planted.casters).
  const treeCasters: Mesh[] = [], shadowOnly = new Set<AbstractMesh>();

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
  const candidates = { data: [] as AbstractMesh[], length: 0 };
  // For a camera that sees none of the scenery's layers (the one that draws the radio, which
  // sees that alone): only the meshes on layers of their own.
  const special = { data: [] as AbstractMesh[], length: 0 };
  let stale = true;
  const laidOn = [...parts, ...builtStructures.slabs];
  const streets = createStreets(scene, map, parts.length ? laidOn : parts, scenery, () => { stale = true; });
  const added = scene.onNewMeshAddedObservable.add(() => { stale = true; });
  const removedMesh = scene.onMeshRemovedObservable.add(() => { stale = true; });
  scene.getActiveMeshCandidates = () => {
    if (stale) {
      treeBatches.look();
      candidates.data = scene.meshes.filter((m) => !shadowOnly.has(m) && !isBatched(m) && (!(m instanceof Mesh && (reaches.has(m) || streets?.meshes.has(m))) || m.isEnabled(false)));
      const late = candidates.data.filter(isDrawnLate);
      if (late.length) candidates.data = [...candidates.data.filter((m) => !isDrawnLate(m)), ...late];
      candidates.length = candidates.data.length;
      // Held against the camera by the box around them, not only the ball: a street or a taxiway fills little of that.
      for (const mesh of candidates.data) if (mesh.isWorldMatrixFrozen) mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_STANDARD;
      special.data = scene.meshes.filter((m) => !(m.layerMask & DEFAULT_LAYERS));
      special.length = special.data.length;
      stale = false;
    }
    const camera = scene.activeCamera;
    return camera && !(camera.layerMask & DEFAULT_LAYERS) ? special : candidates;
  };
  const treeBatches = createTreeBatches(scene), shapeOf = (tile: Mesh) => tile.name.slice(0, tile.name.indexOf('@')); // as tiles.ts calls them
  const isTree = new Set<AbstractMesh>(), isHouse = new Set<AbstractMesh>(builtStructures.houses);
  meshes.push(...builtStructures.all);
  const forests: { show(season: Season): void }[] = [];
  let close: CloseUp | undefined, nearest: Planted['nearest'], toCast: Planted['casters'] | undefined, castersAsked = false;
  /** The first time the scenery's shadows are drawn (sun.ts); they show a moment after the trees. */
  function askCasters() {
    if (castersAsked || !toCast) return;
    castersAsked = true;
    inSlices(toCast.steps(), () => removed).then((made) => {
      if (!made) return;
      for (const mesh of made.meshes) { freezeStill(mesh); shadowOnly.add(mesh); }
      meshes.push(...made.meshes);
      treeCasters.push(...made.meshes);
      stale = true;
      version = ++versions;
    }).catch((e: unknown) => { if (!scene.isDisposed) reportMissing('tree shadows', e); });
  }
  function closeUpMade(made: readonly Mesh[]) {
    for (const mesh of made) {
      freezeStill(mesh);
      trees.push(mesh);
      isTree.add(mesh);
      treeBatches.add(mesh, shapeOf(mesh));
      reaches.set(mesh, close!.reach);
    }
  }
  /** Makes and drops near trees; whether any came or went. */
  function updateCloseUp(moved: boolean, eye: Vector3, aircraft: Vector3) {
    if (!close) return false;
    const before = trees.length;
    let changed = false;
    if (moved) {
      const { made, gone } = close.move([eye, aircraft]);
      changed = made.length + gone.length > 0;
      if (gone.length) {
        const out = new Set<Mesh>(gone);
        for (const mesh of gone) { isTree.delete(mesh); reaches.delete(mesh); boxes.delete(mesh); }
        trees.splice(0, before, ...trees.filter((m) => !out.has(m)));
      }
      closeUpMade(made);
    }
    const until = performance.now() + CLOSE_UP_MS;
    do {
      const made = close.makeNext();
      if (!made.length) break;
      closeUpMade(made);
      changed = true;
    } while (performance.now() < until);
    return changed;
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
  finish(meshes, new Set(builtStructures.buildings.map((m) => m.material)));
  const ground = createBatch('terrain', scene, { last: true });
  for (const { mesh, pick } of blocks) ground.add(mesh, { pick });
  function setObjects(objects: FieldMap['objects']) {
    const { added: made } = authored.set(objects);
    finish(made, new Set(made.map((m) => m.material)));
    version = ++versions;
    stale = true;
  }
  setObjects(map.objects);
  function setBuildings(structures: FieldMap['structures']) {
    const old = new Set<AbstractMesh>(builtStructures.buildings);
    for (const mesh of builtStructures.buildings) { reaches.delete(mesh); boxes.delete(mesh); isHouse.delete(mesh); }
    meshes.splice(0, meshes.length, ...meshes.filter((m) => !old.has(m)));
    for (const material of new Set(builtStructures.buildings.map((m) => m.material))) material?.dispose(true, true);
    for (const mesh of old) mesh.dispose();
    // The paving stays as it is.
    const { buildings: made, houses } = buildStructures(scene, withoutCity(map, structures).map((s) => (isBuildingKind(s.kind) ? s : { ...s, removed: true })), paint, reach, scenery, photo);
    builtStructures = { ...builtStructures, buildings: made, houses };
    for (const mesh of houses) {
      isHouse.add(mesh);
      if (reach !== Infinity) reaches.set(mesh, reach + TILE * 0.71);
    }
    for (const mesh of made) mesh.setEnabled(buildingsShown);
    meshes.push(...made);
    finish(made, new Set(made.map((m) => m.material)));
    version = ++versions;
    stale = true;
    lastEye.x = Infinity; // the tiles in reach, at the next update
  }
  // Trees, the map's and those from a file (FieldMap.treeFile): planted when the file and
  // the models have loaded (none if they fail: the photo still shows the woods).
  let removed = false;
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
    close = planted.closeUp;
    nearest = planted.nearest;
    nearest?.showAll(treesShown);
    for (const [mesh, far] of planted.reach) reaches.set(mesh, far);
    lastEye.x = Infinity; // show and hide the new tiles at the next update
    planted.show(season);
    forests.push(planted);
  }).catch((e: unknown) => { if (!scene.isDisposed) reportMissing('trees', e); });
  return {
    casters() {
      askCasters();
      return { trees: treesShown ? treeCasters : [], buildings: buildingsShown ? buildings() : [], treeReach, reach };
    },
    trees,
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
      if (!updateCloseUp(moved, eye, aircraft) && !moved) return;
      if (moved) {
        lastEye.copyFrom(eye);
        lastAircraft.copyFrom(aircraft);
      }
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
        if (mesh.isEnabled(false) !== shown) mesh.setEnabled(shown);
        if (box.near) mesh.isVisible = away <= dense * dense;
      });
      stale = true;
    },
    showTrees(shown) {
      treesShown = shown;
      nearest?.showAll(shown);
      version = ++versions;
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
      added.remove();
      removedMesh.remove();
      scene.setDefaultCandidateProviders();
      const materials = new Set([...meshes.map((m) => m.material), ...authored.materials]);
      for (const m of [...close?.materials ?? [], ...nearest?.materials ?? []]) materials.add(m);
      ground.dispose();
      treeBatches.dispose();
      for (const mesh of [...meshes, ...authored.meshes]) mesh.dispose();
      close?.dispose();
      nearest?.dispose();
      streets?.dispose();
      toCast?.dispose();
      for (const m of materials) m?.dispose(true, true);
    },
  };
}
