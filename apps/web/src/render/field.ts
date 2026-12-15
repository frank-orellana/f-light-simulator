// The scenery of a field map (core map.ts): ground with its hills, structures,
// landmarks and trees. Built once and never moved. Performance: each mesh is a draw call
// per camera, so repeated objects are thin instances of one mesh (one draw call for all),
// and everything is frozen in place. Houses and trees, by the thousand, are in square tiles
// instead: a camera skips the tiles out of its sight, and those beyond the scenery's reach.
import type { Material } from '@babylonjs/core/Materials/material';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import {
  decodeTrees, heightAt, treeShown, withTerrain, type FieldMap, type FileTree, type Structure,
} from '@f-light/core/map';
import { withBuildings, type BuildingRow } from '@f-light/core/buildings';
import { decodeTerrain } from '@f-light/core/terrain';
import type { Season, SceneryDetail } from '@f-light/core/settings';
import { fadeWithDistance } from './distanceFade';
import { GRASS, groundMaterial, type WorldBaseTexture } from './groundMaterial';
import { receiveShade, type Casters } from './sceneryShade';
import { terrainMeshes } from './terrain';
import { DEFAULT_LAYERS } from './cameras';
import { instances, levelDistance, tiled, TILE } from './tiles';
import { KINDS, loadTrees, planter, type Kind, type Trees } from './vegetation';
import { buildRunwayOverlay } from './runwayOverlay';


type Paint = (name: string, r: number, g: number, b: number) => StandardMaterial;

/** Ground size and the spacing of its grid, in metres: hills need vertices to bend. */
const GROUND = 14000;
const CELL = 100;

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
 * half its diagonal); and how far trees do: they fade out over the last part of it (FADE),
 * so no tile's edge shows. Every tree is solid on every device (App.vue), so every one that
 * can be flown into is drawn. See docs/TREES.md.
 */
const SCENERY: Record<SceneryDetail, { trees: number; dense: number; reach: number; treeReach: number }> = {
  low: { trees: 0.3, dense: 300, reach: 900, treeReach: 900 },
  medium: { trees: 0.55, dense: 500, reach: 1500, treeReach: 1500 },
  high: { trees: 1, dense: Infinity, reach: Infinity, treeReach: 2500 },
};
/** The tree tiles are shown or hidden again once the camera or the aircraft has moved this far, m. */
const MOVED = 10;
/** Trees fade out from this share of their reach. */
const FADE = 0.85;
/** Trunks show this far at most, m: farther, one is under a pixel wide even at 1080p. */
const TRUNKS = 800;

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
// House walls and roofs, as New England has them: white, grey, beige, pale blue, yellow, red.
const WALLS = [[0.92, 0.92, 0.9], [0.75, 0.76, 0.75], [0.85, 0.8, 0.68], [0.68, 0.76, 0.82], [0.9, 0.84, 0.6], [0.6, 0.3, 0.25]];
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
function buildStructures(scene: Scene, structures: readonly Structure[], paint: Paint, reach: number, photo?: Material) {
  const white = paint('tinted', 1, 1, 1); // coloured per instance
  const roofWhite = paint('tintedRoof', 1, 1, 1); // tinted roofs drawn cleanly ahead of wall edges
  const parts: Record<string, { material: Material; shape: 'box' | 'wallBox' | 'flatRoof' | 'slopes' | 'ends'; tinted?: boolean }> = {
    paving: { material: photo ?? paint('paving', 0.3, 0.3, 0.32), shape: 'box' },
    asphalt: { material: paint('asphalt', 0.3, 0.3, 0.32), shape: 'box' },
    concrete: { material: paint('concrete', 0.62, 0.62, 0.6), shape: 'box' },
    marking: { material: paint('marking', 0.95, 0.95, 0.95), shape: 'box' },
    taxiLine: { material: paint('taxiLine', 0.92, 0.74, 0.14), shape: 'box' },
    hangar: { material: paint('hangarWall', 0.68, 0.72, 0.76), shape: 'wallBox' },
    hangarEnds: { material: paint('hangarEnds', 0.68, 0.72, 0.76), shape: 'ends' },
    hangarRoof: { material: paint('hangarRoof', 0.5, 0.52, 0.55), shape: 'slopes' },
    door: { material: paint('hangarDoor', 0.32, 0.36, 0.42), shape: 'box' },
    wall: { material: paint('buildingWall', 0.9, 0.86, 0.76), shape: 'wallBox' },
    window: { material: paint('window', 0.15, 0.2, 0.28), shape: 'wallBox' },
    roof: { material: paint('roof', 0.4, 0.38, 0.36), shape: 'flatRoof' },
    walls: { material: white, shape: 'wallBox', tinted: true },
    gables: { material: white, shape: 'ends', tinted: true },
    slopes: { material: roofWhite, shape: 'slopes', tinted: true },
    flatRoofs: { material: roofWhite, shape: 'flatRoof', tinted: true },
  };
  // Roofs win over wall/gable edges at long distances; window bands sit 2 cm out from walls.
  inFront(parts.roof.material);
  inFront(parts.hangarRoof.material);
  inFront(roofWhite);
  inFront(parts.window.material);
  inFront(parts.marking.material); // 5 mm above the runway
  inFront(parts.taxiLine.material); // 5 mm above taxiways
  const placed: Record<string, { matrices: Matrix[]; colours: number[][]; where: number[] }> =
    Object.fromEntries(Object.keys(parts).map((p) => [p, { matrices: [], colours: [], where: [] }]));
  const overlays: Mesh[] = [];
  const BELOW = 0.02; // flat paving sits flush on the ground
  const FOUNDATION = 1.5; // buildings extend below ground so sloped hills never expose gaps
  for (const [n, s] of structures.entries()) {
    const turn = Quaternion.RotationAxis(Vector3.Up(), s.heading ?? 0);
    // A part in the structure's own axes: centre (x, y, z) from its footprint's centre.
    const add = (part: string, x: number, y: number, z: number, w: number, h: number, l: number, colour?: number[]) => {
      const offset = new Vector3(x, y, z).applyRotationQuaternion(turn);
      placed[part].matrices.push(Matrix.Compose(new Vector3(w, h, l), turn, offset.addInPlaceFromFloats(s.x, 0, s.z)));
      placed[part].where.push(s.x, s.z);
      if (colour) placed[part].colours.push(colour);
    };
    const paving = s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron';
    const ground = s.ground ?? 0, h = s.top - ground + (paving ? BELOW : FOUNDATION);
    const body = (part: string, colour?: number[]) => add(part, 0, s.top - h / 2, 0, s.width, h, s.length, colour);
    /** A pitched roof from the top to the ridge, overhanging by eave metres; its gable ends. */
    const pitched = (slopes: string, ends: string, eave: number, roof?: number[], wall?: number[]) => {
      const rise = s.ridge! - s.top, drop = eave * rise / (s.width / 2); // the slope carried on past the walls
      add(slopes, 0, s.top - drop, 0, s.width + 2 * eave, rise + drop, s.length + 2 * eave, roof);
      add(ends, 0, s.top, 0, s.width, rise, s.length, wall);
    };
    if (s.kind === 'runway' && s.runway) {
      // Procedural runway overlays render the full pavement and markings (or grass corner
      // markers) directly; skip the duplicate coplanar slab underneath to prevent z-fighting.
      overlays.push(buildRunwayOverlay(scene, s, overlays.length));
    } else if (photo && paving) body('paving'); // markings in the photo
    else if (s.kind === 'runway') {
      body('asphalt');
      // Centre-line dashes: half of every runway width, or of every 4 m on narrow strips.
      const every = Math.max(4, s.width), dash = every / 2, y = s.top + 0.005;
      for (let z = -s.length / 2 + every; z < s.length / 2 - every / 2; z += every) {
        add('marking', 0, y, z, Math.max(0.15, s.width / 60), 0.01, dash);
      }
    } else if (s.kind === 'taxiway') {
      body('asphalt');
      // Continuous yellow centerline so taxiways read distinctly from runways.
      if (s.length > 1) {
        add('taxiLine', 0, s.top + 0.005, 0, Math.max(0.14, s.width / 45), 0.01, s.length - 0.4);
      }
    } else if (s.kind === 'apron') body('concrete');
    else if (s.kind === 'hangar') {
      body('hangar');
      if (s.ridge !== undefined) pitched('hangarRoof', 'hangarEnds', 0.3);
      else add('roof', 0, s.top, 0, s.width, 1, s.length);
      if (s.door !== undefined) {
        const doorHeight = (s.top - ground) * 0.75;
        add('door', s.door * (s.width / 2 + 0.03), ground + doorHeight / 2, 0, 0.06, doorHeight, s.length * 0.8);
      }
    } else if (s.kind === 'house' || s.ridge !== undefined) {
      const wall = WALLS[Math.floor(pick(n) * WALLS.length)], roof = ROOFS[Math.floor(pick(n + 0.5) * ROOFS.length)];
      body('walls', wall);
      if (s.ridge !== undefined) pitched('slopes', 'gables', 0.4, roof, wall);
      else add('flatRoofs', 0, s.top, 0, s.width, 1, s.length, FLAT_ROOF);
    } else {
      body('wall');
      add('roof', 0, s.top, 0, s.width, 1, s.length);
      // A band of windows on every side of each floor (3 m floors).
      for (let floor = 0; floor + 3 <= s.top - ground; floor += 3) {
        add('window', 0, ground + floor + 1.6, 0, s.width + 0.04, 1.2, s.length + 0.04);
      }
    }
  }
  const BUILDING_PARTS = new Set(['hangar', 'hangarEnds', 'hangarRoof', 'door', 'wall', 'window', 'roof', 'walls', 'gables', 'slopes', 'flatRoofs']);
  const meshes: Mesh[] = [...overlays];
  const buildings: Mesh[] = [];
  const houses: Mesh[] = []; // the tiles among them
  const used = new Set<Material>();
  for (const [name, part] of Object.entries(parts)) {
    const { matrices, colours, where } = placed[name];
    if (!matrices.length) continue;
    const mesh = part.shape === 'box' ? MeshBuilder.CreateBox(name, { size: 1 }, scene)
      : part.shape === 'wallBox' ? wallBox(name, scene)
      : part.shape === 'flatRoof' ? flatRoof(name, scene)
      : prism(name, scene, part.shape);
    mesh.material = part.material;
    used.add(part.material);
    if (part.tinted) { // houses
      const tiles = tiled(mesh, reach);
      matrices.forEach((m, i) => tiles.add(where[2 * i], where[2 * i + 1], m, colours[i]));
      const built = tiles.build().meshes;
      meshes.push(...built);
      houses.push(...built);
      if (BUILDING_PARTS.has(name)) buildings.push(...built);
      mesh.dispose(false, false); // not its material: the tiles use it
    } else {
      instances(mesh, matrices);
      meshes.push(mesh);
      if (BUILDING_PARTS.has(name)) buildings.push(mesh);
    }
  }
  // Materials not on this map.
  for (const material of new Set(Object.values(parts).map((p) => p.material))) {
    if (!used.has(material) && material !== photo) material.dispose();
  }
  return { all: meshes, buildings, houses, runways: overlays };
}

type Rgb = readonly [number, number, number];
/** A kind of tree's leaves: summer green, and the autumn colours it can turn. */
interface Leaves { summer: Rgb; autumn: readonly Rgb[] }
// New England's: oaks turn russet and brown, maples orange and scarlet, birches yellow,
// red maples (in swamps) scarlet; pines and cedars stay green.
const OAK: Leaves = { summer: [0.24, 0.36, 0.13], autumn: [[0.46, 0.27, 0.1], [0.52, 0.2, 0.08], [0.38, 0.3, 0.13]] };
const MAPLE: Leaves = { summer: [0.27, 0.41, 0.15], autumn: [[0.9, 0.42, 0.08], [0.78, 0.14, 0.07], [0.9, 0.62, 0.12]] };
const BIRCH: Leaves = { summer: [0.34, 0.47, 0.17], autumn: [[0.88, 0.72, 0.16], [0.8, 0.62, 0.12]] };
const RED_MAPLE: Leaves = { summer: [0.22, 0.33, 0.13], autumn: [[0.76, 0.1, 0.07], [0.86, 0.26, 0.06], [0.62, 0.09, 0.1]] };
const PINE: Leaves = { summer: [0.12, 0.25, 0.12], autumn: [[0.12, 0.24, 0.11]] };
const CEDAR: Leaves = { summer: [0.1, 0.21, 0.13], autumn: [[0.11, 0.2, 0.12]] };
/** Broadleaf trees by place (upland, swamp, scrub), as often as they are listed. */
const BROADLEAF: readonly (readonly Leaves[])[] = [
  [OAK, OAK, OAK, OAK, OAK, MAPLE, MAPLE, MAPLE, BIRCH, BIRCH],
  [RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, RED_MAPLE, BIRCH],
  [OAK],
];
type PlantedTree = FileTree;

const treeFiles = new Map<string, Promise<FileTree[]>>();
/** A map's tree file (FieldMap.treeFile), fetched once for the scenery and the physics. */
export function loadTreeFile(file: string): Promise<FileTree[]> {
  let trees = treeFiles.get(file);
  if (!trees) {
    trees = fetch(file).then((r) => r.arrayBuffer()).then(decodeTrees);
    trees.catch(() => treeFiles.delete(file)); // try again next time
    treeFiles.set(file, trees);
  }
  return trees;
}
const onTerrain = new Map<string, Promise<FieldMap>>();
/** A map's buildings file (FieldMap.buildingsFile); none if it fails to load. */
const loadBuildings = (file: string): Promise<BuildingRow[]> => fetch(file).then((r) => r.json()).catch((e: unknown) => {
  console.warn(`buildings ${file}:`, e);
  return [];
});
/**
 * The map on its terrain file (FieldMap.terrainFile) with its buildings (buildingsFile),
 * fetched once: the same object every time. The map as it is without a terrain file, or when
 * it fails to load (flat, with hills).
 */
export function loadTerrain(map: FieldMap): Promise<FieldMap> {
  if (!map.terrainFile) return Promise.resolve(map);
  let loaded = onTerrain.get(map.id);
  if (!loaded) {
    loaded = Promise.all([
      fetch(map.terrainFile).then((r) => r.arrayBuffer()),
      map.buildingsFile ? loadBuildings(map.buildingsFile) : [],
    ]).then(([terrain, buildings]) => withTerrain(withBuildings(map, buildings), decodeTerrain(terrain)));
    loaded.catch(() => onTerrain.delete(map.id)); // try again next time
    onTerrain.set(map.id, loaded);
  }
  return loaded.catch((e: unknown) => {
    console.warn(`terrain ${map.terrainFile}:`, e);
    return map;
  });
}

/** A tree that is not from a file: an upland conifer. */
const CONIFER = 1;

/**
 * Trees (core FieldMap.treeFile) as models (vegetation.ts): each kind of tree as one of the
 * models' kinds, turned, tilted and shaped a little differently, coloured by its kind and
 * place in summer and autumn. share: the part of them drawn far away; the others are in
 * tiles of their own (near), shown only near the camera or the aircraft.
 */
function plantTrees(
  scene: Scene, trees: readonly PlantedTree[], map: FieldMap, share: number, reach: number, scenery: SceneryDetail, models: Trees,
) {
  const planted = planter(scene, models, scenery, reach, share < 1);
  const turn = new Quaternion(), size = new Vector3(), centre = new Vector3();
  for (const [i, t] of trees.entries()) {
    const r = (k: number) => pick(i + k * 0.137); // this tree's own random numbers
    const ground = heightAt(map, t.x, t.z), h = t.height, conifer = t.kind % 2 === 1, where = Math.floor(t.kind / 2);
    const yaw = r(1) * Math.PI * 2, lean = r(2) * 0.08, leanTo = r(3) * Math.PI * 2;
    const leaves = conifer ? (where === 1 ? CEDAR : PINE) : BROADLEAF[where][Math.floor(r(4) * BROADLEAF[where].length)];
    // Leaves a little lighter or darker; in autumn some trees turn late, half green still.
    const shade = 0.82 + r(5) * 0.36, late = r(6) < 0.25 ? 0.5 : 1;
    const turned = leaves.autumn[Math.floor(r(7) * leaves.autumn.length)];
    const summer = leaves.summer.map((c) => c * shade);
    const autumn = turned.map((c, k) => (leaves.summer[k] + (c - leaves.summer[k]) * late) * shade);
    // Spruces and cedars cones; pines and birches tall and narrow; scrub bushes; the other
    // broadleaf trees round, some spreading.
    const kind: Kind = conifer ? (where === 1 || r(8) < 0.5 ? 'spruce' : 'tall')
      : where === 2 ? 'bush' : leaves === BIRCH ? 'tall' : r(8) < 0.3 ? 'spread' : 'round';
    const k = KINDS.indexOf(kind), tall = h / models.heights[k], wide = h * (0.85 + r(9) * 0.3);
    Quaternion.RotationYawPitchRollToRef(yaw, lean * Math.cos(leanTo), lean * Math.sin(leanTo), turn);
    const matrix = Matrix.Compose(size.set(wide, tall, wide * (0.85 + r(11) * 0.3)), turn, centre.set(t.x, ground, t.z));
    planted.add(t.x, t.z, matrix, !treeShown(i, share), k, summer, autumn);
  }
  const built = planted.build();
  const looks: Record<Season, number> = { summer: 0, autumn: 1 };
  return { ...built, show: (season: Season) => built.show(looks[season]) };
}

export interface Field {
  /** What casts shadows seen from (x, z): the buildings and trees shown as far as they are drawn. */
  casters(x: number, z: number): Casters;
  /** The trees' meshes (a part and tile each); grows as trees load. */
  readonly trees: readonly Mesh[];
  /** Another number whenever the casters change but by the place, no two fields' the same. */
  readonly version: number;
  /** Whether mesh is a tile of trees or houses with no part within reach (level metres) of (x, z). */
  tileBeyond(mesh: AbstractMesh, x: number, z: number, reach: number): boolean;
  /**
   * Each frame, with the main camera and the aircraft here: shows every tree near either,
   * past them only the share of the scenery detail. Tiles of trees and houses past their
   * reach from both are disabled, so the scene skips them (thousands, small ones near: their
   * checks cost more than drawing what is in reach); worked out again once either has moved
   * MOVED.
   */
  update(eye: Vector3, aircraft: Vector3): void;
  /** Shows or hides every tree (developers' readout, treeStats.ts). */
  showTrees(shown: boolean): void;
  /** Shows or hides buildings, houses, and hangars (dev preview). */
  showBuildings(shown: boolean): void;
  /** Shows or hides procedural runway overlays (dev preview). */
  showRunways(shown: boolean): void;
  /** Shows or hides the flat procedural ground plane (hidden when world terrain tiles cover a basic airport). */
  showFallbackGround(shown: boolean): void;
  /** Recolours the trees. */
  setSeason(season: Season): void;
  /** Removes the scenery, materials included. */
  dispose(): void;
}

/** The last field's version. */
let versions = 0;

/** Builds the map's scenery, with this much detail, its trees coloured for the season. */
export function buildField(
  scene: Scene,
  map: FieldMap,
  paint: Paint,
  scenery: SceneryDetail,
  season: Season,
  worldBase?: WorldBaseTexture,
  onTreeReach?: (reach: number) => void,
): Field {
  const meshes: Mesh[] = [];
  const { trees: share, dense, reach, treeReach } = SCENERY[scenery];

  const photo = map.imagery?.length || worldBase
    ? groundMaterial(scene, map.imagery ?? [], GRASS, map.origin ? -map.origin.elevation : -Infinity, worldBase)
    : undefined;
  const groundPaint = photo ?? (() => {
    const g = paint('grass', GRASS.r, GRASS.g, GRASS.b);
    g.unfreeze();
    g.zOffset = 2.5;
    g.zOffsetUnits = 36;
    g.freeze();
    return g;
  })();
  let fallbackGround: Mesh | undefined;
  if (map.terrain) meshes.push(...terrainMeshes(scene, map.terrain, groundPaint));
  else {
    // Ground: flat inside the field, hills beyond (heightAt), lit by recomputed normals.
    const ground = MeshBuilder.CreateGround(
      'ground', { width: GROUND, height: GROUND, subdivisions: GROUND / CELL, updatable: true }, scene,
    );
    const positions = ground.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < positions.length; i += 3) positions[i + 1] = heightAt(map, positions[i], positions[i + 2]);
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, ground.getIndices()!, normals);
    ground.updateVerticesData(VertexBuffer.PositionKind, positions);
    ground.updateVerticesData(VertexBuffer.NormalKind, normals);
    ground.refreshBoundingInfo();
    ground.material = groundPaint;
    fallbackGround = ground;
    meshes.push(ground);
  }

  const builtStructures = buildStructures(scene, map.structures, paint, reach, photo);
  const treeCasters: Mesh[] = [];

  // The perimeter is drawn by boundary.ts, at the active view's.
  const trees: Mesh[] = [], near: Mesh[] = [], reaches = new Map<Mesh, number>();
  // As their own limit (tiles.ts), from the tile's centre: its nearest part is never farther.
  if (reach !== Infinity) for (const mesh of builtStructures.houses) reaches.set(mesh, reach + TILE * 0.71);
  // Where the camera and the aircraft were when the tree tiles were last shown or hidden.
  const lastEye = new Vector3(Infinity, 0, 0), lastAircraft = new Vector3(Infinity, 0, 0);
  let treesShown = true, buildingsShown = true, version = ++versions;
  // What the scene looks through for each camera every frame: every mesh but the tiles
  // out of reach. Babylon does some work for every candidate, disabled or not, before it
  // skips it: thousands of tiles cost milliseconds a frame on a phone.
  const candidates = { data: [] as AbstractMesh[], length: 0 };
  // For a camera that sees none of the scenery's layers (the radio screen's display, which
  // sees one square): only the meshes on layers of their own.
  const special = { data: [] as AbstractMesh[], length: 0 };
  let stale = true;
  const added = scene.onNewMeshAddedObservable.add(() => { stale = true; });
  const removedMesh = scene.onMeshRemovedObservable.add(() => { stale = true; });
  scene.getActiveMeshCandidates = () => {
    if (stale) {
      candidates.data = scene.meshes.filter((m) => !(m instanceof Mesh && reaches.has(m)) || m.isEnabled(false));
      candidates.length = candidates.data.length;
      special.data = scene.meshes.filter((m) => !(m.layerMask & DEFAULT_LAYERS));
      special.length = special.data.length;
      stale = false;
    }
    const camera = scene.activeCamera;
    return camera && !(camera.layerMask & DEFAULT_LAYERS) ? special : candidates;
  };
  const isTree = new Set<AbstractMesh>(), isHouse = new Set<AbstractMesh>(builtStructures.houses);
  meshes.push(...builtStructures.all);
  const forests: { show(season: Season): void }[] = [];
  for (const mesh of meshes) {
    mesh.freezeWorldMatrix();
    mesh.receiveShadows = true;
  }
  const casting = new Set(builtStructures.buildings.map((m) => m.material));
  for (const material of new Set(meshes.map((m) => m.material))) receiveShade(material as StandardMaterial, casting.has(material));
  // Trees, the map's and those from a file (FieldMap.treeFile): planted when the file and
  // the models have loaded (none if they fail: the photo still shows the woods).
  let removed = false;
  const listed = map.trees.map((t) => ({ ...t, kind: CONIFER }));
  void Promise.all([map.treeFile ? loadTreeFile(map.treeFile) : [], loadTrees(scene)]).then(([fromFile, models]) => {
    if (removed) return;
    if (onTreeReach) {
      let maxExtent = 0;
      for (const t of fromFile) maxExtent = Math.max(maxExtent, Math.abs(t.x), Math.abs(t.z));
      onTreeReach(maxExtent);
    }
    const planted = plantTrees(scene, [...listed, ...fromFile], map, share, treeReach, scenery, models);
    for (const mesh of planted.meshes) mesh.freezeWorldMatrix();
    meshes.push(...planted.meshes);
    treeCasters.push(...planted.casters);
    version = ++versions;
    trees.push(...planted.meshes);
    for (const mesh of planted.meshes) isTree.add(mesh);
    near.push(...planted.near);
    for (const [mesh, far] of planted.reach) reaches.set(mesh, far);
    lastEye.x = Infinity; // show and hide the new tiles at the next update
    planted.show(season);
    forests.push(planted);
  }).catch((e: unknown) => console.warn('trees:', e));
  return {
    casters: (x, z) => ({
      trees: treesShown ? treeCasters.filter((m) => levelDistance(m, x, z) <= treeReach) : [],
      buildings: buildingsShown ? builtStructures.buildings.filter((m) => levelDistance(m, x, z) <= reach) : [],
    }),
    trees,
    get version() { return version; },
    tileBeyond: (mesh, x, z, reach) => (isTree.has(mesh) || isHouse.has(mesh)) && levelDistance(mesh, x, z) > reach,
    update(eye, aircraft) {
      if (Vector3.DistanceSquared(eye, lastEye) < MOVED ** 2 && Vector3.DistanceSquared(aircraft, lastAircraft) < MOVED ** 2) return;
      lastEye.copyFrom(eye);
      lastAircraft.copyFrom(aircraft);
      for (const [mesh, far] of reaches) {
        const seen = Math.min(levelDistance(mesh, eye.x, eye.z), levelDistance(mesh, aircraft.x, aircraft.z));
        mesh.setEnabled((isTree.has(mesh) ? treesShown : buildingsShown) && seen <= far + 2 * MOVED); // either may move MOVED before the next pass
      }
      stale = true;
      for (const mesh of near) {
        mesh.isVisible = levelDistance(mesh, eye.x, eye.z) <= dense || levelDistance(mesh, aircraft.x, aircraft.z) <= dense;
      }
    },
    showTrees(shown) {
      treesShown = shown;
      version = ++versions;
      lastEye.x = Infinity; // at the next update
    },
    showBuildings(shown) {
      buildingsShown = shown;
      version = ++versions;
      for (const mesh of builtStructures.buildings) mesh.setEnabled(shown);
      stale = true;
      lastEye.x = Infinity; // the tiles in reach, at the next update
    },
    showRunways(shown) {
      version = ++versions;
      for (const mesh of builtStructures.runways) mesh.setEnabled(shown);
      stale = true;
    },
    showFallbackGround(shown) {
      if (!fallbackGround) return;
      fallbackGround.setEnabled(shown);
      stale = true;
    },
    setSeason(next) {
      season = next;
      for (const forest of forests) forest.show(season);
    },
    dispose() {
      removed = true;
      added.remove();
      removedMesh.remove();
      scene.setDefaultCandidateProviders();
      const materials = new Set(meshes.map((m) => m.material));
      for (const mesh of meshes) mesh.dispose();
      for (const m of materials) m?.dispose(true, true);
    },
  };
}
