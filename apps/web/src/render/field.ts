// The scenery of a field map (core map.ts): ground with its hills, structures, perimeter fence,
// landmarks and trees. Built once and never moved. Performance: each mesh is a draw call
// per camera, so repeated objects are thin instances of one mesh (one draw call for all),
// and everything is frozen in place.
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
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

/**
 * The map's structures as boxes, one draw call per part: runways with centre-line dashes,
 * aprons, hangars with their doors, the lounge with window bands and a roof. Each box stands
 * from just below the ground to its top, which is where the physics puts its surface.
 */
/** photo: the ground's material when it shows aerial photos, which then show on paving too. */
function buildStructures(scene: Scene, structures: readonly Structure[], paint: Paint, photo?: Material) {
  const parts: Record<string, Material> = {
    paving: photo ?? paint('paving', 0.3, 0.3, 0.32),
    asphalt: paint('asphalt', 0.3, 0.3, 0.32),
    concrete: paint('concrete', 0.62, 0.62, 0.6),
    marking: paint('marking', 0.95, 0.95, 0.95),
    hangar: paint('hangarWall', 0.68, 0.72, 0.76),
    door: paint('hangarDoor', 0.32, 0.36, 0.42),
    wall: paint('buildingWall', 0.9, 0.86, 0.76),
    window: paint('window', 0.15, 0.2, 0.28),
    roof: paint('roof', 0.4, 0.38, 0.36),
  };
  const placed: Record<string, Matrix[]> = Object.fromEntries(Object.keys(parts).map((p) => [p, []]));
  const BELOW = 0.02; // boxes reach this far into the ground, so no gap shows
  for (const s of structures) {
    const turn = Quaternion.RotationAxis(Vector3.Up(), s.heading ?? 0);
    // A box in the structure's own axes: centre (x, y, z) from its footprint's centre.
    const add = (part: keyof typeof parts, x: number, y: number, z: number, w: number, h: number, l: number) => {
      const offset = new Vector3(x, y, z).applyRotationQuaternion(turn);
      placed[part].push(Matrix.Compose(new Vector3(w, h, l), turn, offset.addInPlaceFromFloats(s.x, 0, s.z)));
    };
    const h = s.top + BELOW;
    const body = (part: keyof typeof parts) => add(part, 0, s.top - h / 2, 0, s.width, h, s.length);
    if (photo && (s.kind === 'runway' || s.kind === 'apron')) body('paving'); // markings in the photo
    else if (s.kind === 'runway') {
      body('asphalt');
      // Centre-line dashes: half of every runway width, or of every 4 m on narrow strips.
      const every = Math.max(4, s.width), dash = every / 2, y = s.top + 0.005;
      for (let z = -s.length / 2 + every; z < s.length / 2 - every / 2; z += every) {
        add('marking', 0, y, z, Math.max(0.15, s.width / 60), 0.01, dash);
      }
    } else if (s.kind === 'apron') body('concrete');
    else if (s.kind === 'hangar') {
      body('hangar');
      add('roof', 0, s.top - 0.15, 0, s.width + 0.04, 0.3, s.length + 0.04);
      const doorHeight = s.top * 0.75;
      add('door', (s.door ?? -1) * (s.width / 2 + 0.03), doorHeight / 2, 0, 0.06, doorHeight, s.length * 0.8);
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
  for (const part of Object.keys(parts) as (keyof typeof parts)[]) {
    if (!placed[part].length) {
      if (parts[part] !== photo) parts[part].dispose(); // not on this map
      continue;
    }
    const mesh = MeshBuilder.CreateBox(part, { size: 1 }, scene);
    mesh.material = parts[part];
    instances(mesh, placed[part]);
    meshes.push(mesh);
  }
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

  // Trees: a trunk and a cone-shaped crown, each scaled to the tree's height.
  const trunk = MeshBuilder.CreateCylinder('trunk', { height: 1, diameter: 0.08, tessellation: 5 }, scene);
  trunk.material = paint('bark', 0.35, 0.24, 0.15);
  const crown = MeshBuilder.CreateCylinder('crown', { height: 1, diameterTop: 0, diameterBottom: 0.45, tessellation: 7 }, scene);
  crown.material = paint('leaves', 0.16, 0.36, 0.14);
  const trunks: Matrix[] = [];
  const crowns: Matrix[] = [];
  for (const t of map.trees) {
    const y = heightAt(map, t.x, t.z);
    trunks.push(at(t.x, y + t.height * 0.2, t.z, t.height, t.height * 0.4, t.height));
    crowns.push(at(t.x, y + t.height * 0.6, t.z, t.height, t.height * 0.8, t.height));
  }
  instances(trunk, trunks);
  instances(crown, crowns);
  meshes.push(trunk, crown);

  for (const mesh of meshes) mesh.freezeWorldMatrix();
  return () => {
    const materials = new Set(meshes.map((m) => m.material));
    for (const mesh of meshes) mesh.dispose();
    for (const m of materials) m?.dispose(true, true);
  };
}
