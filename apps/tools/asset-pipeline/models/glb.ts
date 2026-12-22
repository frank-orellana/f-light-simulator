// Writes a model file's triangles (core model/mesh.ts) as glTF, one binary file: a mesh with a
// primitive per material, its pictures inside. The same model always gives the same bytes, so
// a test can tell a stale file.
import { extname } from 'node:path';
import { modelMeshes, type Detail, type PartMesh } from '../../../../packages/core/src/model/mesh.ts';
import type { Model, ModelMaterial } from '../../../../packages/core/src/model/model.ts';

/** A picture's bytes, by the name a material's texture gives. */
export type ReadTexture = (file: string) => Uint8Array;

const FLOAT = 5126, UINT16 = 5123, UINT32 = 5125;
const VERTICES = 34962, INDICES = 34963;
const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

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
  const out = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], indices: [] as number[] };
  for (const m of meshes) {
    const from = out.positions.length / 3;
    for (const v of m.positions) out.positions.push(v);
    for (const v of m.normals) out.normals.push(v);
    for (const v of m.uvs) out.uvs.push(v);
    for (const i of m.indices) out.indices.push(i + from);
  }
  return out;
}

/** The model as a .glb file. */
export function modelGlb(model: Model, detail: Detail, readTexture: ReadTexture): Uint8Array {
  const meshes = modelMeshes(model, detail);
  const names = Object.keys(model.materials).filter((name) => meshes.some((m) => m.material === name));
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
  const addAccessor = (data: Float32Array | Uint16Array | Uint32Array, type: 'VEC3' | 'VEC2' | 'SCALAR', target: number, more: object = {}) => {
    accessors.push({
      bufferView: addView(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), target), componentType: data instanceof Float32Array ? FLOAT : data instanceof Uint16Array ? UINT16 : UINT32,
      count: data.length / { VEC3: 3, VEC2: 2, SCALAR: 1 }[type], type, ...more,
    });
    return accessors.length - 1;
  };

  // Pictures, each once.
  const files = [...new Set(names.flatMap((n) => model.materials[n].texture?.file ?? []))];
  const images = files.map((file) => ({ name: file, mimeType: MIME[extname(file).toLowerCase()], bufferView: addView(readTexture(file)) }));

  const primitives = names.map((name, material) => {
    const m = merged(meshes.filter((x) => x.material === name));
    // glTF's x runs the other way (right-handed), as the Blender models' does; so the triangles
    // are wound the other way round too.
    const flipX = (list: readonly number[]) => Float32Array.from(list, (v, i) => (i % 3 === 0 ? -v : v) + 0);
    const indices = m.indices.map((_, i) => m.indices[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]);
    const positions = flipX(m.positions);
    const extent = (pick: (a: number, b: number) => number) => [0, 1, 2].map((k) => positions.reduce((e, v, i) => (i % 3 === k ? pick(e, v) : e), positions[k]));
    return {
      attributes: {
        POSITION: addAccessor(positions, 'VEC3', VERTICES, { min: extent(Math.min), max: extent(Math.max) }),
        NORMAL: addAccessor(flipX(m.normals), 'VEC3', VERTICES),
        ...(model.materials[name].texture ? { TEXCOORD_0: addAccessor(Float32Array.from(m.uvs), 'VEC2', VERTICES) } : {}),
      },
      indices: addAccessor(positions.length / 3 > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices), 'SCALAR', INDICES),
      material,
    };
  });

  const materialJson = (name: string) => {
    const { colour, rough = 0.6, metal = 0, glow = 0, opacity = 1, texture }: ModelMaterial = model.materials[name];
    const rgb = linearColour(colour);
    return {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [...rgb, opacity], metallicFactor: metal, roughnessFactor: rough,
        ...(texture ? { baseColorTexture: { index: files.indexOf(texture.file) } } : {}),
      },
      ...(glow ? { emissiveFactor: rgb.map((v) => Number((v * glow).toFixed(5))) } : {}),
      ...(opacity < 1 ? { alphaMode: 'BLEND' } : {}),
    };
  };
  const json = {
    asset: { version: '2.0', generator: 'f-light models' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: model.id, mesh: 0 }], meshes: [{ name: model.id, primitives }],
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
