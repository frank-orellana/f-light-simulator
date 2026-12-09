// The scenery of a field map (core map.ts): ground with its hills, structures, perimeter fence,
// landmarks and trees. Built once and never moved. Performance: each mesh is a draw call
// per camera, so repeated objects are thin instances of one mesh (one draw call for all),
// and everything is frozen in place.
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap, type Structure } from '@f-light/core/map';
import { groundMaterial } from './groundMaterial';

/** Where the scene's light comes from (above, a little east and south). */
export const SUN = new Vector3(0.3, 1, -0.2);
const GRASS = new Color3(0.25, 0.45, 0.2);

type Paint = (name: string, r: number, g: number, b: number) => StandardMaterial;

/** Ground size and the spacing of its grid, in metres: hills need vertices to bend. */
const GROUND = 14000;
const CELL = 100;
/** Fence posts along the perimeter, this far apart. */
const POST_EVERY = 20;

/** Copies of mesh at each transform, drawn in one call. */
function instances(mesh: Mesh, transforms: Matrix[]) {
  const buffer = new Float32Array(transforms.length * 16);
  transforms.forEach((m, i) => m.copyToArray(buffer, i * 16));
  mesh.thinInstanceSetBuffer('matrix', buffer, 16, true);
  mesh.thinInstanceRefreshBoundingInfo(); // culled as a whole: the box must hold them all
}
const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
  Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.Identity(), new Vector3(x, y, z));

/** A unit prism for pitched roofs: x and z -0.5..0.5, y 0..1, ridge along z. slopes or gable ends. */
function prism(name: string, scene: Scene, part: 'slopes' | 'ends') {
  const positions = part === 'slopes'
    ? [-0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5, 0.5, 0, -0.5]
    : [-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, 0, 1, 0.5];
  const indices = part === 'slopes' ? [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7] : [0, 2, 1, 3, 5, 4];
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
 */
function buildStructures(scene: Scene, structures: readonly Structure[], paint: Paint, photo?: Material) {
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
  const placed: Record<string, { matrices: Matrix[]; colours: number[] }> =
    Object.fromEntries(Object.keys(parts).map((p) => [p, { matrices: [], colours: [] }]));
  const BELOW = 0.02; // boxes reach this far into the ground, so no gap shows
  for (const [n, s] of structures.entries()) {
    const turn = Quaternion.RotationAxis(Vector3.Up(), s.heading ?? 0);
    // A part in the structure's own axes: centre (x, y, z) from its footprint's centre.
    const add = (part: string, x: number, y: number, z: number, w: number, h: number, l: number, colour?: number[]) => {
      const offset = new Vector3(x, y, z).applyRotationQuaternion(turn);
      placed[part].matrices.push(Matrix.Compose(new Vector3(w, h, l), turn, offset.addInPlaceFromFloats(s.x, 0, s.z)));
      if (colour) placed[part].colours.push(colour[0], colour[1], colour[2], 1);
    };
    const h = s.top + BELOW;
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
        const doorHeight = s.top * 0.75;
        add('door', s.door * (s.width / 2 + 0.03), doorHeight / 2, 0, 0.06, doorHeight, s.length * 0.8);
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
      for (let floor = 0; floor + 3 <= s.top; floor += 3) {
        add('window', 0, floor + 1.6, 0, s.width + 0.04, 1.2, s.length + 0.04);
      }
    }
  }
  const meshes: Mesh[] = [];
  const used = new Set<Material>();
  for (const [name, part] of Object.entries(parts)) {
    const { matrices, colours } = placed[name];
    if (!matrices.length) continue;
    const mesh = part.shape === 'box' ? MeshBuilder.CreateBox(name, { size: 1 }, scene) : prism(name, scene, part.shape);
    mesh.material = part.material;
    used.add(part.material);
    instances(mesh, matrices);
    if (part.tinted) mesh.thinInstanceSetBuffer('color', new Float32Array(colours), 4, true);
    meshes.push(mesh);
  }
  // Materials not on this map.
  for (const material of new Set(Object.values(parts).map((p) => p.material))) {
    if (!used.has(material) && material !== photo) material.dispose();
  }
  return meshes;
}

const enum TreeKind { Deciduous = 0, Evergreen = 1, Swamp = 2 }
interface PlantedTree { x: number; z: number; height: number; kind: number }

/**
 * Trees, one draw call per part: trunks; cones for evergreens; round crowns for broadleaf
 * trees (shorter and darker in swamps). Each crown coloured a little differently.
 */
function plantTrees(scene: Scene, paint: Paint, trees: readonly PlantedTree[], map: FieldMap): Mesh[] {
  if (!trees.length) return [];
  const trunk = MeshBuilder.CreateCylinder('trunk', { height: 1, diameter: 1, tessellation: 5 }, scene);
  trunk.material = paint('bark', 0.35, 0.24, 0.15);
  const cone = MeshBuilder.CreateCylinder('conifer', { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 7 }, scene);
  const round = MeshBuilder.CreateIcoSphere('broadleaf', { radius: 0.5, subdivisions: 1, flat: true }, scene);
  const leaves = paint('leaves', 1, 1, 1); // coloured per tree
  cone.material = round.material = leaves;
  const parts = { trunk: [] as Matrix[], cone: [] as Matrix[], round: [] as Matrix[] };
  const colours = { cone: [] as number[], round: [] as number[] };
  for (const [i, t] of trees.entries()) {
    const y = heightAt(map, t.x, t.z), h = t.height, shade = 0.85 + pick(i + 0.25) * 0.3;
    if (t.kind === TreeKind.Evergreen) {
      parts.trunk.push(at(t.x, y + h * 0.15, t.z, h * 0.03, h * 0.3, h * 0.03));
      parts.cone.push(at(t.x, y + h * 0.6, t.z, h * 0.35, h * 0.8, h * 0.35));
      colours.cone.push(0.13 * shade, 0.29 * shade, 0.14 * shade, 1);
    } else {
      const swamp = t.kind === TreeKind.Swamp, wide = h * (0.55 + pick(i) * 0.2);
      parts.trunk.push(at(t.x, y + h * 0.25, t.z, h * 0.035, h * 0.5, h * 0.035));
      parts.round.push(at(t.x, y + h * 0.65, t.z, wide, h * 0.62, wide));
      const [r, g, b] = swamp ? [0.22, 0.3, 0.14] : [0.27, 0.4, 0.16];
      colours.round.push(r * shade, g * shade, b * shade, 1);
    }
  }
  const meshes: Mesh[] = [];
  for (const [mesh, list] of [[trunk, parts.trunk], [cone, parts.cone], [round, parts.round]] as const) {
    if (!list.length) { mesh.dispose(); continue; }
    instances(mesh, list);
    meshes.push(mesh);
  }
  if (parts.cone.length) cone.thinInstanceSetBuffer('color', new Float32Array(colours.cone), 4, true);
  if (parts.round.length) round.thinInstanceSetBuffer('color', new Float32Array(colours.round), 4, true);
  return meshes;
}

/** Builds the map's scenery; returns what removes it again, materials included. */
export function buildField(scene: Scene, map: FieldMap, paint: Paint) {
  const meshes: Mesh[] = [];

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
  const photo = map.imagery?.length ? groundMaterial(scene, map.imagery, GRASS, SUN) : undefined;
  ground.material = photo ?? paint('grass', GRASS.r, GRASS.g, GRASS.b);
  meshes.push(ground);

  meshes.push(...buildStructures(scene, map.structures, paint, photo));

  // The perimeter: red and white posts, a tall one at each corner.
  const post = MeshBuilder.CreateBox('fencePost', { width: 0.2, height: 1, depth: 0.2 }, scene);
  post.material = paint('fence', 0.85, 0.2, 0.15);
  const posts: Matrix[] = [];
  const half = map.perimeter.ground; // the ground view's: the RC pilot's reference
  for (let s = -half; s < half; s += POST_EVERY) {
    for (const [x, z] of [[s, -half], [half, s], [-s, half], [-half, -s]]) {
      const corner = Math.abs(x) === half && Math.abs(z) === half;
      const h = corner ? 6 : 1.2;
      posts.push(at(x, h / 2, z, 1, h, 1));
    }
  }
  instances(post, posts);
  meshes.push(post);

  meshes.push(...plantTrees(scene, paint, map.trees.map((t) => ({ ...t, kind: TreeKind.Evergreen })), map));
  for (const mesh of meshes) mesh.freezeWorldMatrix();
  // Trees from a file (FieldMap.treeFile): planted when it has loaded.
  let removed = false;
  if (map.treeFile) {
    void fetch(map.treeFile).then((r) => r.arrayBuffer()).then((buffer) => {
      if (removed) return;
      const data = new Int16Array(buffer), trees: PlantedTree[] = [];
      for (let i = 0; i + 3 < data.length; i += 4) {
        trees.push({ x: data[i] / 10, z: data[i + 1] / 10, height: data[i + 2] / 10, kind: data[i + 3] });
      }
      const planted = plantTrees(scene, paint, trees, map);
      for (const mesh of planted) mesh.freezeWorldMatrix();
      meshes.push(...planted);
    }).catch(() => { /* no trees: the photo still shows the woods */ });
  }
  return () => {
    removed = true;
    const materials = new Set(meshes.map((m) => m.material));
    for (const mesh of meshes) mesh.dispose();
    for (const m of materials) m?.dispose(true, true);
  };
}
