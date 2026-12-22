import { Material } from '@babylonjs/core/Materials/material';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { cross, normalize, sub, type Vec3 } from '@f-light/core/math';
import { modelMeshes } from '@f-light/core/model/mesh';
import { MODELS } from '@f-light/core/model/models';
import { findProp, roadSurface, type MapObject, type MapObjects, type RoadPiece } from '@f-light/core/props';
import type { SceneryDetail } from '@f-light/core/settings';
import { axesOf } from '@f-light/core/turn';
import { instances } from './tiles';

type Paint = (name: string, r: number, g: number, b: number) => StandardMaterial;

function transform(object: MapObject): Matrix {
  const [x, y, z] = axesOf(object.heading, object.pitch, object.roll);
  const scale = object.scale ?? 1;
  const [sx, sy, sz] = typeof scale === 'number' ? [scale, scale, scale] : scale;
  return Matrix.FromValues(
    x[0] * sx, x[1] * sx, x[2] * sx, 0,
    y[0] * sy, y[1] * sy, y[2] * sy, 0,
    z[0] * sz, z[1] * sz, z[2] * sz, 0,
    ...object.position, 1,
  );
}

function newMesh(scene: Scene, name: string, data: VertexData, material: StandardMaterial): Mesh {
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.sideOrientation = Material.ClockWiseSideOrientation;
  return mesh;
}

/** One solid ribbon built from the same banked rows as the collision boxes. */
function drawRoad(scene: Scene, road: RoadPiece, paint: Paint): Mesh | undefined {
  const kind = findProp(road.kind);
  if (!kind?.road) return;
  const thickness = kind.road.thickness;
  const data = new VertexData();
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const triangle = (a: Vec3, b: Vec3, c: Vec3) => {
    const normal = normalize(cross(sub(b, a), sub(c, a)));
    const i = positions.length / 3;
    positions.push(...a, ...b, ...c);
    normals.push(...normal, ...normal, ...normal);
    indices.push(i, i + 1, i + 2);
  };
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => {
    triangle(a, b, c);
    triangle(a, c, d);
  };
  const below = ([x, y, z]: Vec3): Vec3 => [x, y - thickness, z];
  const stretches = roadSurface(road, kind);
  for (const rows of stretches) {
    for (let i = 1; i < rows.length; i++) {
      const { left: a, right: b } = rows[i - 1];
      const { left: d, right: c } = rows[i];
      const al = below(a), bl = below(b), cl = below(c), dl = below(d);
      // Match the core ribbon's diagonal. The view from above sees the upward-facing side.
      quad(a, d, c, b);
      quad(al, bl, cl, dl);
      quad(a, al, dl, d);
      quad(b, c, cl, bl);
    }
  }
  if (!road.closed) {
    const first = stretches[0][0], last = stretches.at(-1)!.at(-1)!;
    quad(first.left, first.right, below(first.right), below(first.left));
    quad(last.right, last.left, below(last.left), below(last.right));
  }
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  const material = kind.surface === 'concrete' ? paint('path', 0.42, 0.40, 0.37) : paint('kart-asphalt', 0.14, 0.15, 0.16);
  return newMesh(scene, 'road:' + road.id, data, material);
}

/** Static road meshes and one thin instance batch per model material. */
export function drawMapObjects(scene: Scene, file: MapObjects, scenery: SceneryDetail, paint: Paint): Mesh[] {
  const meshes: Mesh[] = [];
  for (const road of file.roads) {
    const mesh = drawRoad(scene, road, paint);
    if (mesh) meshes.push(mesh);
  }
  for (const model of MODELS) {
    const transforms = file.objects.filter((o) => o.kind === model.id).map(transform);
    if (!transforms.length) continue;
    const detail = scenery === 'low' || scenery === 'medium' ? 'low' : 'high';
    const batches = new Map<string, { positions: number[]; normals: number[]; indices: number[] }>();
    for (const part of modelMeshes(model, detail)) {
      if (part.seen === 'never' || part.seen === 'pilot') continue;
      let batch = batches.get(part.material);
      if (!batch) {
        batch = { positions: [], normals: [], indices: [] };
        batches.set(part.material, batch);
      }
      const offset = batch.positions.length / 3;
      for (const i of part.indices) batch.indices.push(i + offset);
      for (const p of part.positions) batch.positions.push(p);
      for (const n of part.normals) batch.normals.push(n);
    }
    for (const [material, batch] of batches) {
      const name = 'prop:' + model.id + ':' + material;
      const color = Color3.FromHexString(model.materials[material].colour);
      const data = Object.assign(new VertexData(), batch);
      const mesh = newMesh(scene, name, data, paint(name, color.r, color.g, color.b));
      instances(mesh, transforms);
      meshes.push(mesh);
    }
  }
  return meshes;
}
