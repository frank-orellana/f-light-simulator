// Writes a model file's triangles (core model/mesh.ts) as glTF, one binary file: a mesh with a
// primitive per material, its pictures inside. An aircraft's has more nodes: its moving parts and
// wing pieces, named and turned as the game moves them (movingParts.ts). The same model always gives the same bytes, so
// a test can tell a stale file.
import { extname } from 'node:path';
import { cross, dot, sub, type Vec3 } from '../../../../packages/core/src/math.ts';
import { massProperties } from '../../../../packages/core/src/model/aircraft.ts';
import { withoutCovered } from '../../../../packages/core/src/model/covered.ts';
import type { Detail } from '../../../../packages/core/src/levels.ts';
import { modelMeshes, type Moving, type PartMesh, type Pieces } from '../../../../packages/core/src/model/mesh.ts';
import { CUTOUT, type Model, type ModelMaterial } from '../../../../packages/core/src/model/model.ts';

/** A picture's bytes, by the name a material's texture gives. */
export type ReadTexture = (file: string) => Uint8Array;

const FLOAT = 5126, UINT16 = 5123, UINT32 = 5125, UNSIGNED_BYTE = 5121;
const VERTICES = 34962, INDICES = 34963;
const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

/** Linear [0..1] RGB triples packed as normalized RGBA8 bytes (4 bytes/vertex, aligned). */
function rgbaBytes(rgb: readonly number[]): Uint8Array {
  const count = rgb.length / 3, out = new Uint8Array(count * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let i = 0; i < count; i++) {
    out[i * 4] = byte(rgb[i * 3]);
    out[i * 4 + 1] = byte(rgb[i * 3 + 1]);
    out[i * 4 + 2] = byte(rgb[i * 3 + 2]);
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** '#rrggbb' as glTF's linear light, 0 to 1. */
export function linearColour(hex: string): [number, number, number] {
  const channel = (at: number) => {
    const s = parseInt(hex.slice(at, at + 2), 16) / 255;
    return Number((s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4).toFixed(5));
  };
  return [channel(1), channel(3), channel(5)];
}

/** The parts' triangles in one material, as one. */
function merged(meshes: readonly PartMesh[]): Omit<PartMesh, 'part' | 'material'> {
  const withColors = meshes.some((m) => m.colors);
  const out = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], ...(withColors ? { colors: [] as number[] } : {}), indices: [] as number[] };
  for (const m of meshes) {
    const from = out.positions.length / 3;
    for (const v of m.positions) out.positions.push(v);
    for (const v of m.normals) out.normals.push(v);
    for (const v of m.uvs) out.uvs.push(v);
    if (withColors) {
      if (m.colors) for (const v of m.colors) out.colors!.push(v);
      else for (let i = 0; i < m.positions.length; i++) out.colors!.push(1);
    }
    for (const i of m.indices) out.indices.push(i + from);
  }
  return out;
}

interface Node { name: string; meshes: PartMesh[]; moving?: Moving }

/** The meshes by the node they are in: one for all that is still, and for an aircraft one per moving part and wing piece,
 * and what only the pilot, or only the others, see: cockpit_* and outside_*. */
function nodesOf(model: Model, meshes: readonly PartMesh[]): Node[] {
  const still: Node = { name: model.id, meshes: [] };
  if (!model.aircraft) return [{ ...still, meshes: [...meshes] }];
  const named = new Map<string, Node>();
  for (const m of meshes) {
    const name = m.moving?.name ?? (m.piece ? `wing_${m.piece}` : m.seen ? `${m.seen === 'pilot' ? 'cockpit' : 'outside'}_${model.id}` : undefined);
    if (!name) { still.meshes.push(m); continue; }
    const node = named.get(name) ?? { name, meshes: [], moving: m.moving };
    node.meshes.push(m);
    named.set(name, node);
  }
  return [...(still.meshes.length ? [still] : []), ...named.values()];
}

/**
 * A node's axes, in glTF's. A hinge lies along its x, and a propeller's or rotor's shaft along its y: how
 * the game turns them (apps/web movingParts.ts). The camera's are the model's.
 */
function axesOf({ name, axis }: Moving): [Vec3, Vec3, Vec3] {
  if (name === 'outside_camera') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const flip = (v: Vec3): Vec3 => [-v[0] + 0, v[1], v[2]];
  const main = flip(axis), unit = (v: Vec3) => { const l = Math.hypot(...v); return v.map((n) => n / l) as Vec3; };
  const other: Vec3 = Math.abs(main[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const across = unit(sub(other, main.map((v) => v * dot(other, main)) as Vec3));
  return /^(prop|tail_rotor)/.test(name) ? [across, main, cross(across, main)] : [main, across, cross(main, across)];
}

/** Whether a colour can go into the corners of a joined mesh: nothing but a colour, and how rough it is. */
const plain = ({ texture, opacity = 1, glow = 0, metal = 0, bothSides }: ModelMaterial) => !texture && opacity === 1 && !glow && !metal && !bothSides;

/** A turn, given as its axes, as glTF's quaternion. */
function quaternion([x, y, z]: [Vec3, Vec3, Vec3]): number[] {
  const t = x[0] + y[1] + z[2];
  const q = t > 0 ? [y[2] - z[1], z[0] - x[2], x[1] - y[0], 1 + t]
    : x[0] > y[1] && x[0] > z[2] ? [1 + x[0] - y[1] - z[2], x[1] + y[0], x[2] + z[0], y[2] - z[1]]
      : y[1] > z[2] ? [x[1] + y[0], 1 + y[1] - x[0] - z[2], y[2] + z[1], z[0] - x[2]]
        : [x[2] + z[0], y[2] + z[1], 1 + z[2] - x[0] - y[1], x[1] - y[0]];
  const l = Math.hypot(...q);
  return q.map((v) => Number((v / l).toFixed(7)) + 0);
}

/** The model as a .glb file. An aircraft's origin is its centre of gravity; what nobody sees is left out. */
export function modelGlb(model: Model, detail: Detail, readTexture: ReadTexture, pieces?: Pieces): Uint8Array {
  const seen = modelMeshes(model, detail, pieces).filter((m) => m.seen !== 'never' && (model.aircraft || m.seen !== 'pilot'));
  const meshes = withoutCovered(seen, model.materials);
  const origin: Vec3 = (model.aircraft && (model.aircraft.balance ?? massProperties(model)?.centre)) ?? [0, 0, 0];
  // A cockpit has a dozen colours on small parts, and a draw each would cost the headset more than its triangles:
  // its plain ones go into the corners of one mesh, under one material.
  const cockpit = `cockpit_${model.id}`, joins = (m: PartMesh) => !!model.aircraft && m.seen === 'pilot' && !m.moving && !m.piece && plain(model.materials[m.material]);
  const joined = meshes.filter(joins);
  const names = Object.keys(model.materials).filter((name) => meshes.some((m) => m.material === name && !joins(m)));
  if (joined.length) names.push(cockpit);
  const chunks: Uint8Array[] = [];
  const bufferViews: object[] = [], accessors: object[] = [];
  let length = 0;
  const addView = (bytes: Uint8Array, target?: number) => {
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...(target ? { target } : {}) });
    const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    chunks.push(padded);
    length += padded.length;
    return bufferViews.length - 1;
  };
  const addAccessor = (data: Float32Array | Uint16Array | Uint32Array | Uint8Array, type: 'VEC4' | 'VEC3' | 'VEC2' | 'SCALAR', target: number, more: object = {}) => {
    accessors.push({
      bufferView: addView(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), target),
      componentType: data instanceof Float32Array ? FLOAT : data instanceof Uint16Array ? UINT16 : data instanceof Uint32Array ? UINT32 : UNSIGNED_BYTE,
      count: data.length / { VEC4: 4, VEC3: 3, VEC2: 2, SCALAR: 1 }[type], type, ...more,
    });
    return accessors.length - 1;
  };

  // Pictures, each once.
  const files = [...new Set(names.flatMap((n) => model.materials[n]?.texture?.file ?? []))];
  const images = files.map((file) => ({ name: file, mimeType: MIME[extname(file).toLowerCase()], bufferView: addView(readTexture(file)) }));

  const nodes = nodesOf(model, meshes);
  const primitivesOf = ({ meshes: own, moving }: Node) => names.flatMap((name, material) => {
    const inIt = own.filter((x) => (joins(x) ? cockpit : x.material) === name);
    if (!inIt.length) return [];
    const m = merged(inIt);
    // glTF's x runs the other way (right-handed), as the Blender models' does; so the triangles
    // are wound the other way round too.
    const flipX = (list: readonly number[]) => Float32Array.from(list, (v, i) => (i % 3 === 0 ? -v : v) + 0);
    const indices = m.indices.map((_, i) => m.indices[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]);
    const axes = moving && axesOf(moving), at = moving ? moving.at : [0, 0, 0];
    /** Into the node's own frame. */
    const inNode = (list: Float32Array, from: readonly number[]) => (axes ? list.map((_, i) => {
      const k = i - (i % 3), v: Vec3 = [list[k] + from[0], list[k + 1] - from[1], list[k + 2] - from[2]];
      return dot(axes[(i % 3) as 0 | 1 | 2], v) + 0;
    }) : list);
    const positions = inNode(flipX(m.positions), at);
    const extent = (pick: (a: number, b: number) => number) => [0, 1, 2].map((k) => positions.reduce((e, v, i) => (i % 3 === k ? pick(e, v) : e), positions[k]));
    return [{
      attributes: {
        POSITION: addAccessor(positions, 'VEC3', VERTICES, { min: extent(Math.min), max: extent(Math.max) }),
        NORMAL: addAccessor(inNode(flipX(m.normals), [0, 0, 0]), 'VEC3', VERTICES),
        ...(model.materials[name]?.texture ? { TEXCOORD_0: addAccessor(Float32Array.from(m.uvs), 'VEC2', VERTICES) } : {}),
        ...(name === cockpit ? { COLOR_0: addAccessor(Float32Array.from(inIt.flatMap((x) => {
          const colour = linearColour(model.materials[x.material].colour);
          return Array.from(x.positions, (_, i) => colour[i % 3]);
        })), 'VEC3', VERTICES) } : m.colors ? { COLOR_0: addAccessor(rgbaBytes(m.colors), 'VEC4', VERTICES, { normalized: true }) } : {}),
      },
      indices: addAccessor(positions.length / 3 > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices), 'SCALAR', INDICES),
      material,
    }];
  });

  const gltfMeshes = nodes.map((n) => ({ name: n.name, primitives: primitivesOf(n) }));

  const materialJson = (name: string) => {
    if (name === cockpit) {
      const corners = joined.reduce((sum, m) => sum + m.positions.length, 0);
      const rough = joined.reduce((sum, m) => sum + (model.materials[m.material].rough ?? 0.6) * m.positions.length, 0) / corners;
      return { name, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: Number(rough.toFixed(2)) } };
    }
    const { colour, rough = 0.6, metal = 0, glow = 0, opacity = 1, bothSides, texture }: ModelMaterial = model.materials[name];
    const rgb = linearColour(colour);
    return {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [...rgb, opacity], metallicFactor: metal, roughnessFactor: rough,
        ...(texture ? { baseColorTexture: { index: files.indexOf(texture.file) } } : {}),
      },
      ...(glow ? { emissiveFactor: rgb.map((v) => Number((v * glow).toFixed(5))) } : {}),
      ...(bothSides ? { doubleSided: true } : {}),
      ...(opacity < 1 ? { alphaMode: 'BLEND' } : texture?.cutout ? { alphaMode: 'MASK', alphaCutoff: CUTOUT } : {}),
    };
  };
  // An aircraft's nodes hang from its centre of gravity.
  const place = (at: readonly number[]) => [-(at[0] - origin[0]), at[1] - origin[1], at[2] - origin[2]].map((v) => Number(v.toFixed(6)) + 0);
  const gltfNodes = nodes.map((n, mesh) => ({
    name: n.name, mesh, ...(model.aircraft ? { translation: place(n.moving?.at ?? [0, 0, 0]) } : {}), ...(n.moving ? { rotation: quaternion(axesOf(n.moving)) } : {}),
  }));
  const json = {
    asset: { version: '2.0', generator: 'f-light models' },
    scene: 0, scenes: [{ nodes: gltfNodes.map((_, i) => i) }], nodes: gltfNodes, meshes: gltfMeshes,
    materials: names.map(materialJson),
    ...(images.length ? { images, samplers: [{ wrapS: 10497, wrapT: 10497 }], textures: files.map((_, source) => ({ source, sampler: 0 })) } : {}),
    accessors, bufferViews, buffers: [{ byteLength: length }],
  };

  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jsonLength + 8 + length).fill(0x20, 20 + text.length, 20 + jsonLength);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, jsonLength, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.set(text, 20);
  view.setUint32(20 + jsonLength, length, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  let at = 28 + jsonLength;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
