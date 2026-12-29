// Reads a .glb from outside (docs/MODELS.md, "Importing models"): its pieces, one per node and
// material, and a first model file that places them. Only what a model file can hold: still
// triangles, plain materials and their colour pictures. Throws, saying what, on anything else it needs.
import { cross, dot, normalize, sub, type Vec3 } from '../../../../packages/core/src/math.ts';
import { freeId } from '../../../../packages/core/src/model/edits.ts';
import type { Piece, Pieces } from '../../../../packages/core/src/model/mesh.ts';
import { MODEL_VERSION, parseModel, type Model, type ModelMaterial, type ModelPart, type ModelSource } from '../../../../packages/core/src/model/model.ts';

/** Enough for anything in the game, and little enough for the editor to redraw as it is dragged. */
export const MAX_TRIANGLES = 50_000;
/** A picture goes inside every model that uses it, bytes. */
const MAX_PICTURE = 1e6;
/** Extensions a file may need: these change nothing we read. */
const HARMLESS = new Set(['KHR_materials_unlit', 'KHR_mesh_quantization']);

interface Accessor { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; sparse?: object }
interface Gltf {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: Vec3; rotation?: number[]; scale?: Vec3 }[];
  meshes?: { name?: string; primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  materials?: {
    name?: string; doubleSided?: boolean; alphaMode?: string; emissiveFactor?: Vec3;
    pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number; baseColorTexture?: { index: number; texCoord?: number; extensions?: object } };
  }[];
  textures?: { source?: number }[];
  images?: { mimeType?: string; bufferView?: number }[];
  accessors?: Accessor[];
  bufferViews?: { byteOffset?: number; byteLength: number; byteStride?: number }[];
  extensionsRequired?: string[];
}

/** A piece where it stands in the file, in our axes. */
interface Found { name: string; node: string; material: number | undefined; centre: Vec3; size: Vec3; piece: Piece }

function open(glb: Uint8Array): { json: Gltf; bin: Uint8Array } {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (glb.length < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) throw new Error('not a .glb file (glTF 2, binary)');
  const length = view.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as Gltf;
  const needs = (json.extensionsRequired ?? []).filter((e) => !HARMLESS.has(e));
  if (needs.length) throw new Error(`needs ${needs.join(', ')}: export it again without`);
  return { json, bin: glb.subarray(28 + length) };
}

const COMPONENTS: Record<number, { bytes: number; most: number; read: (v: DataView, at: number) => number }> = {
  5120: { bytes: 1, most: 127, read: (v, at) => v.getInt8(at) },
  5121: { bytes: 1, most: 255, read: (v, at) => v.getUint8(at) },
  5122: { bytes: 2, most: 32767, read: (v, at) => v.getInt16(at, true) },
  5123: { bytes: 2, most: 65535, read: (v, at) => v.getUint16(at, true) },
  5125: { bytes: 4, most: 1, read: (v, at) => v.getUint32(at, true) },
  5126: { bytes: 4, most: 1, read: (v, at) => v.getFloat32(at, true) },
};

/** An accessor's numbers, `width` to an entry. */
function numbers({ json, bin }: { json: Gltf; bin: Uint8Array }, index: number, width: number): number[] {
  const a = json.accessors?.[index], c = a && COMPONENTS[a.componentType];
  if (!a || !c || a.sparse || { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type] !== width) throw new Error(`accessor ${index} cannot be read`);
  if (a.bufferView === undefined) return Array.from({ length: a.count * width }, () => 0);
  const view = json.bufferViews![a.bufferView], data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = view.byteStride ?? c.bytes * width;
  return Array.from({ length: a.count * width }, (_, i) => {
    const v = c.read(data, from + Math.floor(i / width) * stride + (i % width) * c.bytes);
    return a.normalized ? Math.max(-1, v / c.most) : v;
  });
}

/** A node's turn and scale as three columns, and its place. */
interface Placed { x: Vec3; y: Vec3; z: Vec3; at: Vec3 }
const WHOLE: Placed = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], at: [0, 0, 0] };
const turn = (m: Placed, v: readonly number[]): Vec3 => [0, 1, 2].map((k) => m.x[k] * v[0] + m.y[k] * v[1] + m.z[k] * v[2]) as Vec3;
const place = (m: Placed, v: readonly number[]): Vec3 => turn(m, v).map((n, k) => n + m.at[k]) as Vec3;
function placedOf({ matrix: m, translation: at = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1] }: NonNullable<Gltf['nodes']>[number]): Placed {
  if (m) return { x: [m[0], m[1], m[2]], y: [m[4], m[5], m[6]], z: [m[8], m[9], m[10]], at: [m[12], m[13], m[14]] };
  const by = (v: Vec3, k: number) => v.map((n) => n * k) as Vec3;
  return {
    x: by([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], s[0]),
    y: by([2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], s[1]),
    z: by([2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)], s[2]), at,
  };
}

const idOf = (name: string | undefined, otherwise: string) => {
  const id = (name ?? '').normalize('NFD').replace(/[^\w-]+/g, '_').replace(/^[^A-Za-z]+|_+$/g, '');
  return id || otherwise;
};

/** Every piece in the file, always in the same order with the same names. */
function findPieces(file: { json: Gltf; bin: Uint8Array }): Found[] {
  const { json } = file, out: Found[] = [], names = new Set<string>();
  let triangles = 0;
  const walk = (at: number, parent: Placed, above: readonly number[]) => {
    const node = json.nodes?.[at];
    if (!node || above.includes(at)) throw new Error(`node ${at} cannot be read`);
    const own = placedOf(node), m: Placed = { x: turn(parent, own.x), y: turn(parent, own.y), z: turn(parent, own.z), at: place(parent, own.at) };
    const mesh = node.mesh === undefined ? undefined : json.meshes?.[node.mesh], nodeName = idOf(node.name ?? mesh?.name, 'part');
    for (const p of mesh?.primitives ?? []) {
      if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined) continue; // points and lines
      const raw = numbers(file, p.attributes.POSITION, 3), count = raw.length / 3;
      const index = p.indices === undefined ? Array.from({ length: count }, (_, i) => i) : numbers(file, p.indices, 1);
      if (!index.length) continue;
      if ((triangles += index.length / 3) > MAX_TRIANGLES) throw new Error(`more than ${MAX_TRIANGLES} triangles: too detailed for the game`);
      const uvs = p.attributes.TEXCOORD_0 === undefined ? undefined : numbers(file, p.attributes.TEXCOORD_0, 2);
      const normals = p.attributes.NORMAL === undefined ? undefined : numbers(file, p.attributes.NORMAL, 3);
      // glTF's x runs to our left: a reflection, as a node scaled by a negative number is. One turns the triangles inside out.
      const flip = ([x, y, z]: Vec3): Vec3 => [-x + 0, y, z];
      const mirrored = dot(cross(m.x, m.y), m.z) < 0, order = mirrored ? [0, 1, 2] : [0, 2, 1];
      const upright: Placed = { x: cross(m.y, m.z), y: cross(m.z, m.x), z: cross(m.x, m.y), at: [0, 0, 0] }; // how normals turn, whatever the scale
      const points = Array.from({ length: count }, (_, i) => flip(place(m, raw.slice(i * 3, i * 3 + 3))));
      const piece: Piece = { positions: [], normals: [], uvs: [], indices: [] };
      const least = [0, 1, 2].map((k) => points.reduce((v, q) => Math.min(v, q[k]), Infinity)), most = [0, 1, 2].map((k) => points.reduce((v, q) => Math.max(v, q[k]), -Infinity));
      const centre = least.map((v, k) => (v + most[k]) / 2) as Vec3, size = least.map((v, k) => Math.max(1e-6, most[k] - v)) as Vec3;
      const add = (i: number, normal: Vec3) => {
        piece.positions.push(...points[i].map((v, k) => (v - centre[k]) / size[k]));
        piece.normals.push(...normal);
        piece.uvs.push(...(uvs ? uvs.slice(i * 2, i * 2 + 2) : [0, 0]));
      };
      if (normals) for (let i = 0; i < count; i++) add(i, normalize(flip(turn(upright, normals.slice(i * 3, i * 3 + 3)).map((v) => (mirrored ? -v : v)) as Vec3)));
      for (let t = 0; t + 2 < index.length; t += 3) {
        const corners = order.map((k) => index[t + k]);
        if (normals) piece.indices.push(...corners);
        else { // none given: flat
          const [a, b, c] = corners.map((i) => points[i]), n = cross(sub(b, a), sub(c, a));
          if (Math.hypot(...n) === 0) continue;
          for (const i of corners) { piece.indices.push(piece.positions.length / 3); add(i, normalize(n)); }
        }
      }
      const name = freeId(names, nodeName);
      names.add(name);
      out.push({ name, node: `${at} ${nodeName}`, material: p.material, centre, size, piece });
    }
    for (const child of node.children ?? []) walk(child, m, [...above, at]);
  };
  for (const root of json.scenes?.[json.scene ?? 0]?.nodes ?? []) walk(root, WHOLE, []);
  if (!out.length) throw new Error('nothing to show in it');
  return out;
}

/** A file's pieces, as mesh parts name them ('<file>/<name>'), each in a box 1 m a side round its origin. */
export const glbPieces = (glb: Uint8Array, file: string): Pieces => new Map(findPieces(open(glb)).map((f) => [`${file}/${f.name}`, f.piece]));

/** glTF's linear light as '#rrggbb'. */
const hex = (rgb: readonly number[]) => `#${rgb.slice(0, 3).map((v) => {
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, s)) * 255).toString(16).padStart(2, '0');
}).join('')}`;
const round = (v: number, digits = 4) => Number(v.toFixed(digits)) + 0;

export interface ImportOptions {
  id: string;
  source: ModelSource;
  /** Its longest side, m. Missing: as the file has it. */
  longest?: number;
}

/**
 * The first model file for a .glb: its pieces as parts in one group, standing on the ground round the
 * origin. And the pictures its materials name, to go beside the others (surfaces/).
 */
export function importGlb(glb: Uint8Array, { id, source, longest }: ImportOptions): { model: Model; pictures: { name: string; bytes: Uint8Array }[] } {
  const file = open(glb), { json, bin } = file, found = findPieces(file);
  const least = [0, 1, 2].map((k) => Math.min(...found.map((f) => f.centre[k] - f.size[k] / 2))), most = [0, 1, 2].map((k) => Math.max(...found.map((f) => f.centre[k] + f.size[k] / 2)));
  const scale = longest ? longest / Math.max(...most.map((v, k) => v - least[k])) : 1;
  const origin = [(least[0] + most[0]) / 2, least[1], (least[2] + most[2]) / 2];

  const pictures = new Map<number, { name: string; bytes: Uint8Array }>();
  const pictureOf = (texture: number): string => {
    const at = json.textures?.[texture]?.source, image = at === undefined ? undefined : json.images?.[at], view = image?.bufferView === undefined ? undefined : json.bufferViews?.[image.bufferView];
    const type = { 'image/png': 'png', 'image/jpeg': 'jpg' }[image?.mimeType ?? ''];
    if (at === undefined || !view || !type) throw new Error('a picture is not a PNG or JPEG inside the file');
    if (view.byteLength > MAX_PICTURE) throw new Error(`a picture of ${(view.byteLength / 1e6).toFixed(1)} MB: make it smaller than ${MAX_PICTURE / 1e6} MB (1024 × 1024 is plenty)`);
    let picture = pictures.get(at);
    if (!picture) pictures.set(at, picture = { name: `${id}-${pictures.size + 1}.${type}`, bytes: bin.slice(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength) });
    return picture.name;
  };
  const materials: Record<string, ModelMaterial> = {}, named = new Map<number | undefined, string>();
  for (const index of new Set(found.map((f) => f.material))) {
    const m = (index === undefined ? undefined : json.materials?.[index]) ?? {}, pbr = m.pbrMetallicRoughness ?? {};
    const { baseColorFactor: colour = [1, 1, 1, 1], baseColorTexture: picture } = pbr;
    if (picture && (picture.texCoord || Object.keys(picture.extensions ?? {}).length)) throw new Error(`material ${m.name ?? index}: its picture is placed in a way we do not read`);
    const name = freeId(Object.keys(materials), idOf(m.name, 'paint')), glow = Math.min(1, Math.max(0, ...(m.emissiveFactor ?? [])));
    named.set(index, name);
    materials[name] = {
      colour: hex(colour), rough: round(pbr.roughnessFactor ?? 1, 2), ...(pbr.metallicFactor === 0 ? {} : { metal: round(pbr.metallicFactor ?? 1, 2) }),
      ...(glow ? { glow: round(glow, 2) } : {}), ...(m.alphaMode === 'BLEND' && colour[3] < 1 ? { opacity: round(colour[3], 2) } : {}),
      ...(m.doubleSided ? { bothSides: true } : {}), ...(picture ? { texture: { file: pictureOf(picture.index), size: 1, ...(m.alphaMode === 'MASK' ? { cutout: true as const } : {}) } } : {}),
    };
  }

  const parts: ModelPart[] = [], ids = new Set<string>();
  const nodes = new Map<string, Found[]>();
  for (const f of found) nodes.set(f.node, [...(nodes.get(f.node) ?? []), f]);
  for (const [node, list] of nodes) {
    const inGroup = new Set<string>();
    const own = list.map((f): ModelPart => {
      const partId = freeId(inGroup, named.get(f.material)!);
      inGroup.add(partId);
      return {
        id: partId, shape: 'mesh', piece: `${id}.glb/${f.name}`, material: named.get(f.material)!,
        at: f.centre.map((v, k) => round((v - origin[k]) * scale)) as Vec3, size: f.size.map((v) => Math.max(0.0001, round(v * scale))) as Vec3,
      };
    });
    const partId = freeId(ids, node.slice(node.indexOf(' ') + 1));
    ids.add(partId);
    parts.push(list.length > 1 ? { id: partId, shape: 'group', parts: own } : { ...own[0], id: partId });
  }
  const model = parseModel({ version: MODEL_VERSION, id, source: { ...source, file: `${id}.glb` }, materials, parts: [{ id: 'imported', shape: 'group', parts }] });
  return { model, pictures: [...pictures.values()] };
}
