// Trees as meshes: what forestTrees.ts (the model library) and treeSet.ts (the game's tree sets) share.
import { add, cross, normalize, sub, type Vec3 } from '../../../../packages/core/src/math.ts';

/** A mesh in glTF's axes (y up, x to our left), the tree's foot at the origin. */
export interface Mesh { at: Vec3[]; uv: [number, number][]; index: number[] }

/** Triangles joined by corners in the same place, each such piece with its surface, the largest first. */
export function pieces({ at, index }: Mesh): { triangles: number[]; area: number }[] {
  const parent = at.map((_, i) => i), first = new Map<string, number>(), out = new Map<number, { triangles: number[]; area: number }>();
  const top = (i: number) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  at.forEach((p, i) => {
    const key = p.map((v) => v.toFixed(5)).join();
    if (first.has(key)) parent[i] = top(first.get(key)!); else first.set(key, i);
  });
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) parent[top(index[t + k])] = top(index[t]);
  for (let t = 0; t < index.length; t += 3) {
    const id = top(index[t]), piece = out.get(id) ?? { triangles: [], area: 0 }, [a, b, c] = [0, 1, 2].map((k) => at[index[t + k]]);
    piece.triangles.push(t);
    piece.area += Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;
    out.set(id, piece);
  }
  return [...out.values()].sort((a, b) => b.area - a.area);
}

/** The largest limbs that `most` triangles are enough for: the corners each triangle keeps. At least the largest one. */
export function largestLimbs(wood: Mesh, most: number): number[] {
  const index: number[] = [];
  for (const { triangles } of pieces(wood)) {
    if (index.length && index.length / 3 + triangles.length > most) continue;
    for (const t of triangles) index.push(...wood.index.slice(t, t + 3));
  }
  return index;
}

/** A mesh of those alone. */
export function limbs(wood: Mesh, most: number): Mesh {
  const index: number[] = [], out: Mesh = { at: [], uv: [], index }, moved = new Map<number, number>();
  for (const i of largestLimbs(wood, most)) {
    if (!moved.has(i)) { moved.set(i, out.at.length); out.at.push(wood.at[i]); out.uv.push(wood.uv[i]); }
    index.push(moved.get(i)!);
  }
  return out;
}

/** Round limbs: each corner faces as the triangles round it do. */
export function woodNormals({ at, index }: Mesh): Vec3[] {
  const sums = new Map<string, Vec3>(), key = (p: Vec3) => p.map((v) => v.toFixed(5)).join();
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at[index[t + k]]), n = cross(sub(b, a), sub(c, a));
    for (const p of [a, b, c]) sums.set(key(p), add(sums.get(key(p)) ?? [0, 0, 0], n));
  }
  return at.map((p) => { const n = sums.get(key(p)); return n && Math.hypot(...n) > 0 ? normalize(n) : [0, 1, 0]; });
}

/** A mesh as a file has it. colours: what multiplies its picture at each corner; picture: which of glb's. */
export interface FileMesh extends Mesh { normals: Vec3[]; colours?: Vec3[]; picture?: number }

/** A .glb of these meshes, a node each, with these pictures (PNG or JPEG) inside and a material for each. */
export function glb(meshes: Record<string, FileMesh>, pictures: { bytes: Uint8Array; cutout: boolean }[] = []): Uint8Array {
  const chunks: Buffer[] = [], accessors: object[] = [], bufferViews: object[] = [];
  let length = 0;
  const view = (data: Buffer) => {
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.length });
    const whole = Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4)]);
    chunks.push(whole);
    length += whole.length;
    return bufferViews.length - 1;
  };
  const put = (type: string, numbers: number[], count: number, limits: object = {}) => {
    const data = Buffer.from(type === 'SCALAR' ? Uint32Array.from(numbers).buffer : Float32Array.from(numbers).buffer);
    accessors.push({ bufferView: view(data), componentType: type === 'SCALAR' ? 5125 : 5126, count, type, ...limits });
    return accessors.length - 1;
  };
  const list = Object.entries(meshes).map(([name, { at, uv, normals, colours, picture, index }]) => {
    const [min, max] = [Math.min, Math.max].map((f) => [0, 1, 2].map((k) => at.reduce((v, p) => f(v, Math.fround(p[k])), Math.fround(at[0][k]))));
    const attributes = {
      POSITION: put('VEC3', at.flat(), at.length, { min, max }), NORMAL: put('VEC3', normals.flat(), at.length), TEXCOORD_0: put('VEC2', uv.flat(), at.length),
      ...(colours && { COLOR_0: put('VEC4', colours.flatMap((c) => [...c, 1]), at.length) }),
    };
    return { name, primitives: [{ attributes, indices: put('SCALAR', index, index.length), ...(picture !== undefined && { material: picture }) }] };
  });
  const images = pictures.map(({ bytes }) => ({ bufferView: view(Buffer.from(bytes)), mimeType: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' }));
  const text = JSON.stringify({
    asset: { version: '2.0', generator: 'f-light trees' }, scene: 0, scenes: [{ nodes: list.map((_, i) => i) }], nodes: list.map(({ name }, mesh) => ({ name, mesh })), meshes: list,
    ...(pictures.length && {
      images, textures: images.map((_, source) => ({ source })),
      materials: pictures.map(({ cutout }, i) => ({ name: `picture_${i}`, pbrMetallicRoughness: { baseColorTexture: { index: i }, metallicFactor: 0 }, ...(cutout && { alphaMode: 'MASK', doubleSided: true }) })),
    }),
    accessors, bufferViews, buffers: [{ byteLength: length }],
  });
  const json = Buffer.from(text.padEnd(Math.ceil(Buffer.byteLength(text) / 4) * 4)), head = Buffer.alloc(20), middle = Buffer.alloc(8);
  [0x46546c67, 2, 28 + json.length + length, json.length, 0x4e4f534a].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  [length, 0x004e4942].forEach((n, i) => middle.writeUInt32LE(n, i * 4));
  return Buffer.concat([head, json, middle, ...chunks]);
}
