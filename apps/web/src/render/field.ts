// The scenery of a field map (core map.ts): ground with its hills, structures,
// landmarks and trees. Built once and never moved. Performance: each mesh is a draw call
// per camera, so repeated objects are thin instances of one mesh (one draw call for all),
// and everything is frozen in place. Houses and trees, by the thousand, are in square tiles
// instead: a camera skips the tiles out of its sight, and those beyond the scenery's reach.
import '@babylonjs/core/Meshes/thinInstanceMesh';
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
import { decodeTerrain } from '@f-light/core/terrain';
import type { Season, SceneryDetail } from '@f-light/core/settings';
import { fadeWithDistance } from './distanceFade';
import { GRASS, groundMaterial } from './groundMaterial';
import { terrainMeshes } from './terrain';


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

/** Side of the tiles of houses and trees, in metres. */
const TILE = 500;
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
/** Trees fade out from this share of their reach. */
const FADE = 0.85;
/** Trunks show this far at most, m: farther, one is under a pixel wide even at 1080p. */
const TRUNKS = 800;

/** Level distance from (x, z) to the nearest part of a mesh's box, m (0 inside it). */
function levelDistance(mesh: AbstractMesh, x: number, z: number) {
  const { minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
  return Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.z - z, 0, z - max.z));
}

/** Copies of mesh at each transform, drawn in one call. */
function instances(mesh: Mesh, transforms: Matrix[]) {
  const buffer = new Float32Array(transforms.length * 16);
  transforms.forEach((m, i) => m.copyToArray(buffer, i * 16));
  mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
  mesh.thinInstanceRefreshBoundingInfo(); // culled as a whole: the box must hold them all
}
/**
 * Copies of one mesh, gathered into tiles by where they stand: a copy of the mesh per tile,
 * each one draw call, hidden from cameras farther than reach.
 * Colours: per copy, one list per look (season), the first shown.
 */
function tiled(source: Mesh, reach: number) {
  const tiles = new Map<string, { matrices: Matrix[]; looks: number[][] }>();
  return {
    add(x: number, z: number, matrix: Matrix, ...looks: number[][]) {
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, tile = { matrices: [], looks: looks.map(() => []) });
      tile.matrices.push(matrix);
      looks.forEach((colour, i) => tile.looks[i].push(colour[0], colour[1], colour[2], 1));
    },
    /** The tiles' meshes, and what shows look i on all of them. Then dispose of the source. */
    build() {
      const meshes: Mesh[] = [], shows: ((look: number) => void)[] = [];
      for (const [key, { matrices, looks }] of tiles) {
        const mesh = source.clone(`${source.name}@${key}`);
        mesh.makeGeometryUnique(); // instances are kept in the geometry: shared, every tile would draw the last's
        instances(mesh, matrices);
        if (reach !== Infinity) mesh.addLODLevel(reach + TILE * 0.71, null);
        if (looks.length) {
          const colours = new Float32Array(looks[0]);
          mesh.thinInstanceSetBuffer('color', colours, 4, false);
          shows.push((look) => { colours.set(looks[look]); mesh.thinInstanceBufferUpdated('color'); });
        }
        meshes.push(mesh);
      }
      return { meshes, show: (look: number) => { for (const s of shows) s(look); } };
    },
  };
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
  const parts: Record<string, { material: Material; shape: 'box' | 'slopes' | 'ends'; tinted?: boolean }> = {
    paving: { material: photo ?? paint('paving', 0.3, 0.3, 0.32), shape: 'box' },
    asphalt: { material: paint('asphalt', 0.3, 0.3, 0.32), shape: 'box' },
    concrete: { material: paint('concrete', 0.62, 0.62, 0.6), shape: 'box' },
    marking: { material: paint('marking', 0.95, 0.95, 0.95), shape: 'box' },
    hangar: { material: paint('hangarWall', 0.68, 0.72, 0.76), shape: 'box' },
    hangarEnds: { material: paint('hangarEnds', 0.68, 0.72, 0.76), shape: 'ends' },
    hangarRoof: { material: paint('hangarRoof', 0.5, 0.52, 0.55), shape: 'slopes' },
    door: { material: paint('hangarDoor', 0.32, 0.36, 0.42), shape: 'box' },
    wall: { material: paint('buildingWall', 0.9, 0.86, 0.76), shape: 'box' },
    window: { material: paint('window', 0.15, 0.2, 0.28), shape: 'box' },
    roof: { material: paint('roof', 0.4, 0.38, 0.36), shape: 'box' },
    walls: { material: white, shape: 'box', tinted: true },
    gables: { material: white, shape: 'ends', tinted: true },
    slopes: { material: white, shape: 'slopes', tinted: true },
  };
  // Flat roofs share their top with the walls'; window bands sit 2 cm out from them.
  inFront(parts.roof.material);
  inFront(parts.window.material);
  inFront(parts.marking.material); // 5 mm above the runway
  const placed: Record<string, { matrices: Matrix[]; colours: number[][]; where: number[] }> =
    Object.fromEntries(Object.keys(parts).map((p) => [p, { matrices: [], colours: [], where: [] }]));
  const BELOW = 0.02; // boxes reach this far into the ground, so no gap shows
  for (const [n, s] of structures.entries()) {
    const turn = Quaternion.RotationAxis(Vector3.Up(), s.heading ?? 0);
    // A part in the structure's own axes: centre (x, y, z) from its footprint's centre.
    const add = (part: string, x: number, y: number, z: number, w: number, h: number, l: number, colour?: number[]) => {
      const offset = new Vector3(x, y, z).applyRotationQuaternion(turn);
      placed[part].matrices.push(Matrix.Compose(new Vector3(w, h, l), turn, offset.addInPlaceFromFloats(s.x, 0, s.z)));
      placed[part].where.push(s.x, s.z);
      if (colour) placed[part].colours.push(colour);
    };
    const ground = s.ground ?? 0, h = s.top - ground + BELOW;
    const body = (part: string, colour?: number[]) => add(part, 0, s.top - h / 2, 0, s.width, h, s.length, colour);
    /** A pitched roof from the top to the ridge, overhanging by eave metres; its gable ends. */
    const pitched = (slopes: string, ends: string, eave: number, roof?: number[], wall?: number[]) => {
      const rise = s.ridge! - s.top, drop = eave * rise / (s.width / 2); // the slope carried on past the walls
      add(slopes, 0, s.top - drop, 0, s.width + 2 * eave, rise + drop, s.length + 2 * eave, roof);
      add(ends, 0, s.top, 0, s.width, rise, s.length, wall);
    };
    const paving = s.kind === 'runway' || s.kind === 'taxiway' || s.kind === 'apron';
    if (photo && paving) body('paving'); // markings in the photo
    else if (s.kind === 'runway') {
      body('asphalt');
      // Centre-line dashes: half of every runway width, or of every 4 m on narrow strips.
      const every = Math.max(4, s.width), dash = every / 2, y = s.top + 0.005;
      for (let z = -s.length / 2 + every; z < s.length / 2 - every / 2; z += every) {
        add('marking', 0, y, z, Math.max(0.15, s.width / 60), 0.01, dash);
      }
    } else if (s.kind === 'taxiway') body('asphalt');
    else if (s.kind === 'apron') body('concrete');
    else if (s.kind === 'hangar') {
      body('hangar');
      if (s.ridge !== undefined) pitched('hangarRoof', 'hangarEnds', 0.3);
      else add('roof', 0, s.top - 0.15, 0, s.width + 0.04, 0.3, s.length + 0.04);
      if (s.door !== undefined) {
        const doorHeight = (s.top - ground) * 0.75;
        add('door', s.door * (s.width / 2 + 0.03), ground + doorHeight / 2, 0, 0.06, doorHeight, s.length * 0.8);
      }
    } else if (s.kind === 'house' || s.ridge !== undefined) {
      const wall = WALLS[Math.floor(pick(n) * WALLS.length)], roof = ROOFS[Math.floor(pick(n + 0.5) * ROOFS.length)];
      body('walls', wall);
      if (s.ridge !== undefined) pitched('slopes', 'gables', 0.4, roof, wall);
      else add('walls', 0, s.top, 0, s.width + 0.2, 0.3, s.length + 0.2, roof);
    } else {
      body('wall');
      add('roof', 0, s.top - 0.2, 0, s.width + 0.06, 0.4, s.length + 0.06);
      // A band of windows on every side of each floor (3 m floors).
      for (let floor = 0; floor + 3 <= s.top - ground; floor += 3) {
        add('window', 0, ground + floor + 1.6, 0, s.width + 0.04, 1.2, s.length + 0.04);
      }
    }
  }
  const meshes: Mesh[] = [];
  const used = new Set<Material>();
  for (const [name, part] of Object.entries(parts)) {
    const { matrices, colours, where } = placed[name];
    if (!matrices.length) continue;
    const mesh = part.shape === 'box' ? MeshBuilder.CreateBox(name, { size: 1 }, scene) : prism(name, scene, part.shape);
    mesh.material = part.material;
    used.add(part.material);
    if (part.tinted) { // houses
      const tiles = tiled(mesh, reach);
      matrices.forEach((m, i) => tiles.add(where[2 * i], where[2 * i + 1], m, colours[i]));
      meshes.push(...tiles.build().meshes);
      mesh.dispose(false, false); // not its material: the tiles use it
    } else {
      instances(mesh, matrices);
      meshes.push(mesh);
    }
  }
  // Materials not on this map.
  for (const material of new Set(Object.values(parts).map((p) => p.material))) {
    if (!used.has(material) && material !== photo) material.dispose();
  }
  return meshes;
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
/**
 * The map on its terrain file (FieldMap.terrainFile), fetched once: the same object every
 * time. The map as it is without one, or when the file fails to load (flat, with hills).
 */
export function loadTerrain(map: FieldMap): Promise<FieldMap> {
  if (!map.terrainFile) return Promise.resolve(map);
  let loaded = onTerrain.get(map.id);
  if (!loaded) {
    loaded = fetch(map.terrainFile).then((r) => r.arrayBuffer()).then((b) => withTerrain(map, decodeTerrain(b)));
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
 * Trees (core FieldMap.treeFile), one draw call per part and tile: trunks; cones for
 * spruces and cedars; round crowns for broadleaf trees and, high on a long trunk, for
 * pines. Every tree is turned, tilted and shaped a little differently, and coloured by its
 * kind and place in summer and autumn. share: the part of them drawn far away; the others
 * are in tiles of their own (near), shown only near the camera or the aircraft.
 */
function plantTrees(scene: Scene, paint: Paint, trees: readonly PlantedTree[], map: FieldMap, share: number, reach: number) {
  if (!trees.length) return { meshes: [] as Mesh[], near: [] as Mesh[], show: (_season: Season) => {} };
  // Few faces (thousands are drawn), none never seen: the trunks have no caps.
  const trunkMesh = MeshBuilder.CreateCylinder('trunk', { height: 1, diameter: 1, tessellation: 4, cap: Mesh.NO_CAP }, scene);
  trunkMesh.material = paint('bark', 0.33, 0.25, 0.18);
  const coneMesh = MeshBuilder.CreateCylinder('conifer', { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 6, cap: Mesh.NO_CAP }, scene);
  const crownMesh = MeshBuilder.CreateIcoSphere('crown', { radius: 0.5, subdivisions: 1, flat: true }, scene);
  coneMesh.material = crownMesh.material = paint('leaves', 1, 1, 1); // coloured per tree
  const trunkReach = Math.min(reach, TRUNKS);
  fadeWithDistance(trunkMesh.material, trunkReach * FADE, trunkReach);
  fadeWithDistance(coneMesh.material, reach * FADE, reach);
  const tiles = () => ({ trunk: tiled(trunkMesh, trunkReach), cone: tiled(coneMesh, reach), crown: tiled(crownMesh, reach) });
  const far = tiles(), near = share < 1 ? tiles() : far;
  const turn = new Quaternion(), size = new Vector3(), centre = new Vector3();
  const place = (parts: typeof far.crown, t: PlantedTree, y: number, w: number, h: number, d: number, yaw: number, lean: number, leanTo: number, ...looks: number[][]) => {
    Quaternion.RotationYawPitchRollToRef(yaw, lean * Math.cos(leanTo), lean * Math.sin(leanTo), turn);
    parts.add(t.x, t.z, Matrix.Compose(size.set(w, h, d), turn, centre.set(t.x, y, t.z)), ...looks);
  };
  for (const [i, t] of trees.entries()) {
    const { trunk, cone, crown } = treeShown(i, share) ? far : near;
    const r = (k: number) => pick(i + k * 0.137); // this tree's own random numbers
    const ground = heightAt(map, t.x, t.z), h = t.height, conifer = t.kind % 2 === 1, where = Math.floor(t.kind / 2);
    const yaw = r(1) * Math.PI * 2, lean = r(2) * 0.08, leanTo = r(3) * Math.PI * 2;
    const leaves = conifer ? (where === 1 ? CEDAR : PINE) : BROADLEAF[where][Math.floor(r(4) * BROADLEAF[where].length)];
    // Leaves a little lighter or darker; in autumn some trees turn late, half green still.
    const shade = 0.82 + r(5) * 0.36, late = r(6) < 0.25 ? 0.5 : 1;
    const turned = leaves.autumn[Math.floor(r(7) * leaves.autumn.length)];
    const summer = leaves.summer.map((c) => c * shade);
    const autumn = turned.map((c, k) => (leaves.summer[k] + (c - leaves.summer[k]) * late) * shade);
    if (conifer && (where === 1 || r(8) < 0.5)) { // spruce or cedar: a cone nearly to the ground
      const w = h * (where === 1 ? 0.22 : 0.3 + r(9) * 0.12);
      place(trunk, t, ground + h * 0.12, h * 0.025, h * 0.24, h * 0.025, yaw, lean, leanTo);
      place(cone, t, ground + h * 0.57, w, h * 0.86, w * (0.85 + r(10) * 0.3), yaw, lean, leanTo, summer, autumn);
    } else if (conifer) { // pine: a long bare trunk, an uneven crown at the top
      const w = h * (0.35 + r(9) * 0.2);
      place(trunk, t, ground + h * 0.36, h * 0.03, h * 0.72, h * 0.03, yaw, lean, leanTo);
      place(crown, t, ground + h * 0.8, w, h * (0.3 + r(10) * 0.15), w * (0.75 + r(11) * 0.4), yaw, lean, leanTo, summer, autumn);
    } else { // broadleaf: oaks broad, birches narrow; scrub low and bushy
      const scrub = where === 2;
      const w = h * (scrub ? 0.8 : leaves === BIRCH ? 0.4 : 0.5 + r(9) * 0.35), tall = h * (0.5 + r(10) * 0.22);
      place(trunk, t, ground + (h - tall) / 2, h * 0.035, h - tall, h * 0.035, yaw, lean, leanTo);
      place(crown, t, ground + h - tall / 2, w, tall, w * (0.75 + r(11) * 0.4), yaw, lean, leanTo, summer, autumn);
    }
  }
  const build = (set: typeof far) => [set.trunk.build(), set.cone.build(), set.crown.build()];
  const farParts = build(far), nearParts = near === far ? [] : build(near);
  for (const source of [trunkMesh, coneMesh, crownMesh]) source.dispose(false, false); // not the materials: the tiles use them
  const parts = [...farParts, ...nearParts];
  const looks: Record<Season, number> = { summer: 0, autumn: 1 };
  return {
    meshes: parts.flatMap((p) => p.meshes),
    near: nearParts.flatMap((p) => p.meshes),
    show: (season: Season) => { for (const p of parts) p.show(looks[season]); },
  };
}

export interface Field {
  /** What casts shadows: structures and trees (not the ground); grows as trees load. */
  readonly casters: readonly Mesh[];
  /** The trees' meshes (a part and tile each); grows as trees load. */
  readonly trees: readonly Mesh[];
  /** Whether mesh is a tree tile with no part within reach (level metres) of (x, z). */
  treeBeyond(mesh: AbstractMesh, x: number, z: number, reach: number): boolean;
  /**
   * Each frame, with the main camera and the aircraft here: shows every tree near either,
   * past them only the share of the scenery detail.
   */
  update(eye: Vector3, aircraft: Vector3): void;
  /** Recolours the trees. */
  setSeason(season: Season): void;
  /** Removes the scenery, materials included. */
  dispose(): void;
}

/** Builds the map's scenery, with this much detail, its trees coloured for the season. */
export function buildField(scene: Scene, map: FieldMap, paint: Paint, scenery: SceneryDetail, season: Season): Field {
  const meshes: Mesh[] = [];
  const { trees: share, dense, reach, treeReach } = SCENERY[scenery];

  const photo = map.imagery?.length ? groundMaterial(scene, map.imagery, GRASS, map.origin ? -map.origin.elevation : -Infinity) : undefined;
  const groundPaint = photo ?? paint('grass', GRASS.r, GRASS.g, GRASS.b);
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
    meshes.push(ground);
  }

  const casters = buildStructures(scene, map.structures, paint, reach, photo);

  // The perimeter is drawn by boundary.ts, at the active view's.
  const listed = plantTrees(scene, paint, map.trees.map((t) => ({ ...t, kind: CONIFER })), map, share, treeReach);
  casters.push(...listed.meshes);
  const trees = [...listed.meshes], near = [...listed.near];
  const isTree = new Set<AbstractMesh>(trees);
  meshes.push(...casters);
  const forests = [listed];
  for (const mesh of meshes) {
    mesh.freezeWorldMatrix();
    mesh.receiveShadows = true;
  }
  // Trees from a file (FieldMap.treeFile): planted when it has loaded.
  let removed = false;
  if (map.treeFile) {
    void loadTreeFile(map.treeFile).then((fromFile) => {
      if (removed) return;
      const planted = plantTrees(scene, paint, fromFile, map, share, treeReach);
      for (const mesh of planted.meshes) {
        mesh.freezeWorldMatrix();
        mesh.receiveShadows = true;
      }
      meshes.push(...planted.meshes);
      casters.push(...planted.meshes);
      trees.push(...planted.meshes);
      for (const mesh of planted.meshes) isTree.add(mesh);
      near.push(...planted.near);
      planted.show(season);
      forests.push(planted);
    }).catch(() => { /* no trees: the photo still shows the woods */ });
  }
  listed.show(season);
  return {
    casters,
    trees,
    treeBeyond: (mesh, x, z, reach) => isTree.has(mesh) && levelDistance(mesh, x, z) > reach,
    update(eye, aircraft) {
      for (const mesh of near) {
        mesh.isVisible = levelDistance(mesh, eye.x, eye.z) <= dense || levelDistance(mesh, aircraft.x, aircraft.z) <= dense;
      }
    },
    setSeason(next) {
      season = next;
      for (const forest of forests) forest.show(season);
    },
    dispose() {
      removed = true;
      const materials = new Set(meshes.map((m) => m.material));
      for (const mesh of meshes) mesh.dispose();
      for (const m of materials) m?.dispose(true, true);
    },
  };
}
