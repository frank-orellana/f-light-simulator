import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Material } from '@babylonjs/core/Materials/material';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { cross, normalize, sub, type Vec3 } from '@f-light/core/math';
import { bendMesh } from '@f-light/core/model/bend';
import { modelMeshes } from '@f-light/core/model/mesh';
import { findModel, findProp, roadSurface, scaleOf, type MapObject, type MapObjects, type RoadPiece } from '@f-light/core/props';
import type { SceneryDetail } from '@f-light/core/settings';
import { axesOf } from '@f-light/core/turn';
import { reportAsyncError } from '../platform/errors';
import { instances } from './tiles';

type Paint = (name: string, r: number, g: number, b: number) => StandardMaterial;

function transform(object: MapObject): Matrix {
  const [x, y, z] = axesOf(object.heading, object.pitch, object.roll);
  const [sx, sy, sz] = object.bend ? [1, 1, 1] : scaleOf(object); // a bent one's vertices have it already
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

/**
 * The true shapes of a model with pieces from outside, in place of the boxes drawn for them: from its
 * glTF file, a mesh per material as drawn here.
 */
async function loadPieces(scene: Scene, file: string, drawn: ReadonlyMap<string, Mesh>, transforms: readonly Matrix[]) {
  const response = await fetch(file);
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  const model = await LoadAssetContainerAsync(new Uint8Array(await response.arrayBuffer()), scene, {
    pluginExtension: '.glb', name: file, pluginOptions: { gltf: { useSRGBBuffers: false } }, // the pictures as the paints here read them
  });
  for (const loaded of model.meshes) {
    const mesh = drawn.get(loaded.material?.name ?? ''), look = loaded.material;
    if (!mesh || mesh.isDisposed() || !(loaded instanceof Mesh) || !loaded.geometry) continue;
    // The loader's root node turns glTF's axes into ours: baked in, as these stand alone.
    loaded.bakeTransformIntoVertices(loaded.computeWorldMatrix(true));
    VertexData.ExtractFromMesh(loaded, true, true).applyToMesh(mesh);
    instances(mesh, transforms); // kept in the geometry
    const paint = mesh.material as StandardMaterial, picture = (look as PBRMaterial).albedoTexture;
    paint.unfreeze();
    paint.backFaceCulling = look!.backFaceCulling;
    paint.twoSidedLighting = !look!.backFaceCulling;
    if (picture) {
      paint.diffuseTexture = picture;
      model.textures.splice(model.textures.indexOf(picture), 1); // the paint's now
      scene.addTexture(picture);
    }
    paint.freeze();
  }
  model.dispose();
}

type Shape = { positions: number[]; normals: number[]; indices: number[] };

/** The bent objects of a kind in one material, as one mesh where they stand: each has its own shape. */
function bentTogether(shape: Shape, objects: readonly MapObject[], length: number): Shape {
  const all: Shape = { positions: [], normals: [], indices: [] };
  for (const o of objects) {
    const scale = scaleOf(o);
    const positions = shape.positions.map((v, i) => v * scale[i % 3]);
    const normals = shape.normals.slice();
    for (let i = 0; i < normals.length; i += 3) {
      const n = normalize([normals[i] / scale[0], normals[i + 1] / scale[1], normals[i + 2] / scale[2]]);
      [normals[i], normals[i + 1], normals[i + 2]] = n;
    }
    const bent = bendMesh({ positions, normals, indices: shape.indices }, length * scale[2], o.bend!);
    const data = Object.assign(new VertexData(), bent);
    data.transform(transform(o));
    const offset = all.positions.length / 3;
    for (const v of data.positions!) all.positions.push(v);
    for (const v of data.normals!) all.normals.push(v);
    for (const i of data.indices!) all.indices.push(i + offset);
  }
  return all;
}

/** Static road meshes and, per model material, a thin instance batch, and a mesh of the bent ones. */
export function drawMapObjects(scene: Scene, file: MapObjects, scenery: SceneryDetail, paint: Paint): Mesh[] {
  const meshes: Mesh[] = [];
  for (const road of file.roads) {
    const mesh = drawRoad(scene, road, paint);
    if (mesh) meshes.push(mesh);
  }
  for (const id of new Set(file.objects.map((o) => o.kind))) {
    const model = findModel(id);
    if (!model) continue;
    const placed = file.objects.filter((o) => o.kind === id), bent = placed.filter((o) => o.bend);
    const transforms = placed.filter((o) => !o.bend).map(transform);
    const length = bent.length ? findProp(id)?.footprint?.length : undefined;
    const detail = scenery === 'low' || scenery === 'medium' ? 'low' : 'high';
    const batches = new Map<string, Shape>();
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
    const drawn = new Map<string, Mesh>();
    for (const [material, batch] of batches) {
      const name = 'prop:' + model.id + ':' + material;
      const color = Color3.FromHexString(model.materials[material].colour);
      const look = paint(name, color.r, color.g, color.b);
      if (length) meshes.push(newMesh(scene, name + ':bent', Object.assign(new VertexData(), bentTogether(batch, bent, length)), look));
      if (!transforms.length) continue;
      const mesh = newMesh(scene, name, Object.assign(new VertexData(), batch), look);
      instances(mesh, transforms);
      meshes.push(mesh);
      drawn.set(material, mesh);
    }
    const files = findProp(model.id)?.model;
    if (files) loadPieces(scene, detail === 'low' ? files.low : files.file, drawn, transforms).catch(reportAsyncError);
  }
  return meshes;
}
