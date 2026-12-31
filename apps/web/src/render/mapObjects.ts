import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Material } from '@babylonjs/core/Materials/material';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { levelFor } from '@f-light/core/levels';
import { cross, normalize, sub, type Vec3 } from '@f-light/core/math';
import { bendMesh } from '@f-light/core/model/bend';
import { welded, withoutBuried } from '@f-light/core/model/buried';
import { withoutCovered } from '@f-light/core/model/covered';
import { modelMeshes, type PartMesh } from '@f-light/core/model/mesh';
import { filesOf, levelsOf, type Model } from '@f-light/core/model/model';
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
 * The true shapes and pictures of a model with pieces from outside or pictures, in place of the plain
 * shapes drawn until then: from its glTF file, a mesh per material as drawn here.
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
    const cutout = look!.transparencyMode === Material.MATERIAL_ALPHATEST;
    paint.twoSidedLighting = !look!.backFaceCulling && !cutout; // leaves: lit alike from both sides
    if (picture) {
      if (cutout) {
        picture.hasAlpha = true;
        paint.useAlphaFromDiffuseTexture = true; // the test is on the final alpha: the picture's must be in it
        paint.transparencyMode = Material.MATERIAL_ALPHATEST;
        paint.alphaCutOff = (look as PBRMaterial).alphaCutOff;
      }
      paint.diffuseTexture = picture;
      model.textures.splice(model.textures.indexOf(picture), 1); // the paint's now
      scene.addTexture(picture);
    }
    paint.freeze();
  }
  model.dispose();
}

interface Shape { positions: number[]; normals: number[]; indices: number[] }

/** The bent objects of a kind in one material, as one mesh where they stand: each has its own shape. known: those bent before. */
function bentTogether(shape: Shape, objects: readonly MapObject[], length: number, known: Map<string, Shape>): Shape {
  const all: Shape = { positions: [], normals: [], indices: [] };
  const bendOne = (o: MapObject) => {
    const scale = scaleOf(o);
    const positions = shape.positions.map((v, i) => v * scale[i % 3]);
    const normals = shape.normals.slice();
    for (let i = 0; i < normals.length; i += 3) {
      const n = normalize([normals[i] / scale[0], normals[i + 1] / scale[1], normals[i + 2] / scale[2]]);
      [normals[i], normals[i + 1], normals[i + 2]] = n;
    }
    return bendMesh({ positions, normals, indices: shape.indices }, length * scale[2], o.bend!);
  };
  for (const o of objects) {
    const key = `${o.bend} ${scaleOf(o).join(' ')}`;
    let bent = known.get(key);
    if (!bent) known.set(key, bent = bendOne(o));
    const data = Object.assign(new VertexData(), { positions: bent.positions.slice(), normals: bent.normals.slice(), indices: bent.indices });
    data.transform(transform(o));
    const offset = all.positions.length / 3;
    for (const v of data.positions) all.positions.push(v);
    for (const v of data.normals) all.normals.push(v);
    for (const i of data.indices) all.indices.push(i + offset);
  }
  return all;
}

/** Shapes of a colour each as one, each vertex with its colour: a model takes one draw, not one a colour. */
function joined(shapes: readonly { shape: Shape; colour: Color3 }[]): VertexData {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [], colors: number[] = [];
  for (const { shape, colour } of shapes) {
    const offset = positions.length / 3;
    for (const v of shape.positions) positions.push(v);
    for (const v of shape.normals) normals.push(v);
    for (const i of shape.indices) indices.push(i + offset);
    for (let i = 0; i < shape.positions.length; i += 3) colors.push(colour.r, colour.g, colour.b, 1);
  }
  return Object.assign(new VertexData(), { positions, normals, indices, colors });
}

/** What is drawn of a model's parts: what nobody sees is left out. */
const drawnOf = (parts: readonly PartMesh[], materials: Model['materials']) =>
  withoutBuried(withoutCovered(parts, materials), parts, materials).map((part) => ({ ...welded(part), material: part.material }));

/** Parts of a model as one mesh, their colours in its vertices, for a white material. */
export const paintedMesh = (scene: Scene, name: string, { materials }: Model, parts: readonly PartMesh[], material: StandardMaterial): Mesh =>
  newMesh(scene, name, joined(drawnOf(parts, materials).map((shape) => ({ shape, colour: Color3.FromHexString(materials[shape.material].colour) }))), material);

/** The objects and roads drawn on a map. */
export interface DrawnObjects {
  readonly meshes: readonly Mesh[];
  /**
   * Draws these in place of the ones before: only the roads and the kinds of model that changed are made
   * again, so one moved in the track builder leaves the rest of the map as it is.
   */
  set(file: MapObjects | undefined): { added: Mesh[]; removed: Mesh[] };
  /** Their paints, kept from one set to the next, so nothing waits for its shaders. */
  readonly materials: Iterable<StandardMaterial>;
}

/** Static road meshes and, per model, a thin instance batch, and a mesh of the bent ones. */
export function createMapObjects(scene: Scene, scenery: SceneryDetail, makePaint: Paint): DrawnObjects {
  const paints = new Map<string, StandardMaterial>();
  const paint: Paint = (name, r, g, b) => {
    const key = `${name} ${r} ${g} ${b}`; // a model's colours may be edited
    let made = paints.get(key);
    if (!made) paints.set(key, made = makePaint(name, r, g, b));
    return made;
  };
  /** What stands for each road and kind: from what it was drawn, and its meshes. */
  const drawn = new Map<string, { from: readonly unknown[]; meshes: Mesh[] }>();
  const bentBefore = new Map<string, Map<string, Shape>>();
  let meshes: Mesh[] = [];

  function drawKind(model: Model, placed: readonly MapObject[]): Mesh[] {
    const out: Mesh[] = [], bent = placed.filter((o) => o.bend);
    const transforms = placed.filter((o) => !o.bend).map(transform);
    const length = bent.length ? findProp(model.id)?.footprint?.length : undefined;
    const batches = new Map<string, Shape>();
    const seen = modelMeshes(model, scenery).filter((part) => part.seen !== 'never' && part.seen !== 'pilot');
    for (const part of drawnOf(seen, model.materials)) {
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
    const shapes = [...batches].map(([material, shape]) => ({ material, shape, colour: Color3.FromHexString(model.materials[material].colour) }));
    const name = 'prop:' + model.id;
    if (length) {
      const pieces = shapes.map(({ material, shape, colour }) => {
        const key = `${name}:${material}`, known = bentBefore.get(key) ?? new Map<string, Shape>();
        bentBefore.set(key, known);
        return { shape: bentTogether(shape, bent, length, known), colour };
      });
      out.push(newMesh(scene, name + ':bent', joined(pieces), paint('prop', 1, 1, 1)));
    }
    if (!transforms.length) return out;
    const files = findProp(model.id)?.model;
    if (!files) {
      const mesh = newMesh(scene, name, joined(shapes), paint('prop', 1, 1, 1));
      instances(mesh, transforms);
      return [...out, mesh];
    }
    // With pieces from outside or pictures: a mesh and a paint for each material.
    const inMaterial = new Map<string, Mesh>();
    for (const { material, shape, colour } of shapes) {
      const mesh = newMesh(scene, `${name}:${material}`, Object.assign(new VertexData(), shape), paint(`${name}:${material}`, colour.r, colour.g, colour.b));
      instances(mesh, transforms);
      out.push(mesh);
      inMaterial.set(material, mesh);
    }
    // Core knows a piece from outside only as its box, and a tree as a box looks worse than no tree: unseen until loaded.
    const own = [...inMaterial.values()], show = (on: boolean) => { for (const mesh of own) if (!mesh.isDisposed()) mesh.isVisible = on; };
    if (filesOf(model).length) show(false);
    loadPieces(scene, files[levelFor(scenery, levelsOf(model))]!, inMaterial, transforms).catch(reportAsyncError).finally(() => show(true));
    return out;
  }

  return {
    get meshes() { return meshes; },
    materials: { [Symbol.iterator]: () => paints.values() },
    set(file) {
      const added: Mesh[] = [], removed: Mesh[] = [], still = new Set<string>();
      const put = (key: string, from: readonly unknown[], make: () => Mesh[]) => {
        still.add(key);
        const before = drawn.get(key);
        if (before && before.from.length === from.length && before.from.every((v, i) => v === from[i])) return;
        const made = make();
        added.push(...made);
        removed.push(...(before?.meshes ?? []));
        drawn.set(key, { from, meshes: made });
      };
      for (const road of file?.roads ?? []) {
        put('road:' + road.id, [road], () => { const mesh = drawRoad(scene, road, paint); return mesh ? [mesh] : []; });
      }
      const byKind = new Map<string, MapObject[]>();
      for (const o of file?.objects ?? []) {
        const list = byKind.get(o.kind);
        if (list) list.push(o);
        else byKind.set(o.kind, [o]);
      }
      for (const [id, placed] of byKind) {
        const model = findModel(id);
        if (model) put('kind:' + id, [model, ...placed], () => drawKind(model, placed));
      }
      for (const [key, { meshes: old }] of drawn) {
        if (still.has(key)) continue;
        removed.push(...old);
        drawn.delete(key);
      }
      for (const mesh of removed) mesh.dispose();
      meshes = [...drawn.values()].flatMap((d) => d.meshes);
      return { added, removed };
    },
  };
}
