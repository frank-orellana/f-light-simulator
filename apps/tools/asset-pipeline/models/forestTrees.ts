// Puts the trees we have into the model library, in its category "Forest trees" (docs/TREES.md, "In the
// model library"): Blender's oaks and pines, and the five kinds the game's forests are planted with.
//
//   pnpm --filter asset-pipeline forest-trees [id ...]
//
// Writes, for each, an outside model file (imported/), its model file, name and glTF files, and the
// pictures they share (surfaces/). It writes over what was changed in the model editor. The Blender trees are read
// from ../data/trees/review (tree-review/README.md makes them), which only Frank's PC has: name the others elsewhere.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import { help } from '../../../../scripts/help.ts';
import { add, cross, normalize, scale, sub, type Vec3 } from '../../../../packages/core/src/math.ts';
import { modelToJson } from '../../../../packages/core/src/model/modelJson.ts';
import { MODEL_VERSION, parseModel, type ModelMaterial, type ModelPart } from '../../../../packages/core/src/model/model.ts';
import { treeSolids, type TreeKind } from '../../../../packages/core/src/trees.ts';
import { addSurface, listSurfaces, saveModel, type ModelDirs } from '../../race-track-builder/modelFiles.ts';
import { GLB_DIR, IMPORTED_DIR, SURFACES_DIR } from './modelFiles.ts';

const root = join(import.meta.dirname, '../../../..'), REVIEW = join(root, '../data/trees/review'), PHOTOS = join(import.meta.dirname, 'textures'), GAME = join(root, 'apps/web/public/trees');
const dirs: ModelDirs = {
  root, models: join(root, 'packages/core/src/data/models'), registry: join(root, 'packages/core/src/model/models.ts'), glbs: GLB_DIR, surfaces: SURFACES_DIR,
  imported: IMPORTED_DIR, names: join(root, 'apps/tools/race-track-builder/src/i18n/modelNames.es.ts'), deleted: join(root, '.cache/deleted-models'),
};

/** The most triangles of a tree's wood in high detail, and of wood and of all in low (a test allows 500 in all). */
const WOOD = 2000, LOW_WOOD = 200, LOW = 490;

interface Tree {
  spanish: string;
  /** m. */
  height: number;
  /** A folder of the Blender trees, or a kind of the game's. */
  from: { blender: string } | { game: TreeKind };
  leaves: string;
  colour: string;
  /** What of the crown is solid: a ball in it, or a cone. */
  crown: 'ball' | 'cone';
}
const TREES: Record<string, Tree> = {
  blackOak: { spanish: 'Roble negro', height: 17.4, from: { blender: 'O1' }, leaves: 'oakSpray', colour: '#8fa47c', crown: 'ball' },
  cambridgeOak: { spanish: 'Roble de Cambridge', height: 10.8, from: { blender: 'O2' }, leaves: 'oakSpray', colour: '#9cac80', crown: 'ball' },
  whitePine: { spanish: 'Pino blanco', height: 19.4, from: { blender: 'P1' }, leaves: 'pineSpray', colour: '#ffffff', crown: 'cone' },
  tallWhitePine: { spanish: 'Pino blanco alto', height: 22.7, from: { blender: 'P3' }, leaves: 'openPineSpray', colour: '#ffffff', crown: 'ball' },
  mapleTree: { spanish: 'Arce', height: 14, from: { game: 'round' }, leaves: 'leafClumps', colour: '#6f9440', crown: 'ball' },
  birchTree: { spanish: 'Abedul', height: 13, from: { game: 'tall' }, leaves: 'leafClumps', colour: '#87a848', crown: 'ball' },
  spreadingOak: { spanish: 'Roble ancho', height: 11, from: { game: 'spread' }, leaves: 'leafClumps', colour: '#62843a', crown: 'ball' },
  cedarTree: { spanish: 'Cedro', height: 12, from: { game: 'spruce' }, leaves: 'coniferNeedles', colour: '#3f6440', crown: 'cone' },
  forestBush: { spanish: 'Arbusto de bosque', height: 2.2, from: { game: 'bush' }, leaves: 'leafClumps', colour: '#6a8c3e', crown: 'ball' },
};

/** A mesh in glTF's axes (y up, x to our left), the tree's foot at the origin. */
interface Mesh { at: Vec3[]; uv: [number, number][]; index: number[] }
/** A leaf card: its middle, and from there to its right side and its top. Its part of the picture: left, top, right, bottom. */
interface Card { at: Vec3; right: Vec3; up: Vec3; crop: [number, number, number, number] }

// Pictures ---------------------------------------------------------------------------------------

/** A see-through picture, small. What cannot be seen takes the leaves' mean colour: it shows at their edges, far away. */
async function cutout(picture: Sharp): Promise<Uint8Array> {
  const { data, info } = await picture.resize(512, 512).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { n++; for (let k = 0; k < 3; k++) sum[k] += data[i + k]; }
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] < 8) data.set([...sum.map((v) => Math.round(v / n)), 1], i); // 1: a clear pixel would lose its colour
  return sharp(data, { raw: info }).png({ palette: true, quality: 90, effort: 10 }).toBuffer();
}

/** A spray of oak leaves from the leaf photos, as tree-review/bakeSet.mjs makes it: shoots fanning up from the foot. */
async function oakSpray(): Promise<Sharp> {
  const cover = await sharp(join(PHOTOS, 'LeafSet016_Opacity.jpg')).extractChannel(0).toBuffer();
  const sheet = await sharp(join(PHOTOS, 'LeafSet016_Color.jpg')).joinChannel(cover).png().toBuffer(), { width, height } = await sharp(sheet).metadata();
  const w = Math.floor(width / 3), h = Math.floor(height / 2), size = 512, leaves: Promise<OverlayOptions>[] = [];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // the same spray every time
  const leaf = async (x: number, y: number, turn: number, long: number, n: number, light: number): Promise<OverlayOptions> => {
    const one = await sharp(sheet).extract({ left: (n % 3) * w, top: Math.floor(n / 3) * h, width: w, height: h }).resize({ height: Math.round(long) }).modulate({ brightness: light }).png().toBuffer();
    const { data, info } = await sharp(one).rotate((turn * 180) / Math.PI, { background: '#0000' }).png().toBuffer({ resolveWithObject: true });
    // It turns about its foot.
    return { input: data, left: Math.round(x + (Math.sin(turn) * long) / 2 - info.width / 2), top: Math.round(y - (Math.cos(turn) * long) / 2 - info.height / 2) };
  };
  for (const degrees of [-70, 68, -44, 42, -20, 22, 0]) {
    const length = 300 + 130 * random(), a = (degrees * Math.PI) / 180;
    const grow = (along: number, to: number) => {
      const long = 74 + 26 * random(), n = Math.floor(6 * random());
      leaves.push(leaf(size / 2 + Math.sin(a) * along, size - 12 - Math.cos(a) * along, a + to, long, n, 0.55 + 0.75 * random()));
    };
    for (let along = 50; along < length - 60; along += 30) for (const side of [-1, 1]) grow(along, side * (0.7 + 0.4 * random()));
    grow(length - 70, 0);
  }
  return sharp(await sharp({ create: { width: size, height: size, channels: 4, background: '#0000' } }).composite(await Promise.all(leaves)).png().toBuffer());
}

const LEAF_PHOTOS = 'https://ambientcg.com/view?id=LeafSet016';
/** The pictures: how each is made, and the page of the photo it is made from. */
const PICTURES: Record<string, { make: () => Promise<Uint8Array>; page?: string }> = {
  oakBark: { make: () => sharp(join(PHOTOS, 'Bark012_Color.jpg')).resize(512, 512).jpeg({ quality: 78 }).toBuffer(), page: 'https://ambientcg.com/view?id=Bark012' },
  oakSpray: { make: async () => cutout(await oakSpray()), page: LEAF_PHOTOS },
  leafClumps: { make: () => cutout(sharp(join(GAME, 'sprigs.png'))), page: LEAF_PHOTOS },
  coniferNeedles: { make: async () => readFileSync(join(SURFACES_DIR, 'coniferNeedles.png')) }, // drawn for all conifers, kept as it is
  pineSpray: { make: () => cutout(sharp(join(REVIEW, 'P1/spray.png'))) }, // painted by tree-review/generate.py
  openPineSpray: { make: () => cutout(sharp(join(REVIEW, 'P3/spray.png'))) },
};
const pictureFile = (id: string) => listSurfaces(SURFACES_DIR).find((f) => f.startsWith(`${id}.`));

// Shapes -----------------------------------------------------------------------------------------

/** Triangles joined by corners in the same place, each such piece with its surface, the largest first. */
function pieces({ at, index }: Mesh): { triangles: number[]; area: number }[] {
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

/** The largest limbs that `most` triangles are enough for. */
function limbs(wood: Mesh, most: number): Mesh {
  const index: number[] = [], out: Mesh = { at: [], uv: [], index }, moved = new Map<number, number>();
  for (const { triangles } of pieces(wood)) {
    if (index.length / 3 + triangles.length > most) continue;
    for (const t of triangles) for (const i of wood.index.slice(t, t + 3)) {
      if (!moved.has(i)) { moved.set(i, out.at.length); out.at.push(wood.at[i]); out.uv.push(wood.uv[i]); }
      index.push(moved.get(i)!);
    }
  }
  return out;
}

/** Cards spread over the crown: `count` of them, larger where there are fewer. */
function fewer(cards: readonly Card[], count: number): Card[] {
  if (cards.length <= count) return [...cards];
  const larger = Math.sqrt(cards.length / count) * 0.86;
  return Array.from({ length: count }, (_, i) => cards[Math.floor((i * cards.length) / count)]).map((c) => ({ ...c, right: scale(c.right, larger), up: scale(c.up, larger) }));
}

const cardsMesh = (cards: readonly Card[]): Mesh => ({
  at: cards.flatMap(({ at, right, up }) => [sub(sub(at, right), up), sub(add(at, right), up), add(add(at, right), up), add(sub(at, right), up)]),
  uv: cards.flatMap(({ crop: [left, top, right, bottom] }): [number, number][] => [[left, bottom], [right, bottom], [right, top], [left, top]]),
  index: cards.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)),
});

/** Round limbs: each corner faces as the triangles round it do. */
function woodNormals({ at, index }: Mesh): Vec3[] {
  const sums = new Map<string, Vec3>(), key = (p: Vec3) => p.map((v) => v.toFixed(5)).join();
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at[index[t + k]]), n = cross(sub(b, a), sub(c, a));
    for (const p of [a, b, c]) sums.set(key(p), add(sums.get(key(p)) ?? [0, 0, 0], n));
  }
  return at.map((p) => { const n = sums.get(key(p)); return n && Math.hypot(...n) > 0 ? normalize(n) : [0, 1, 0]; });
}

/** Leaves face out of the crown and a little up, so that it is lit as one round thing and not as many cards. */
function leafNormals({ at }: Mesh): Vec3[] {
  const [least, most] = [Math.min, Math.max].map((f) => [0, 1, 2].map((k) => at.reduce((v, p) => f(v, p[k]), at[0][k])));
  return at.map((p) => normalize(p.map((v, k) => (v - (least[k] + most[k]) / 2) / (most[k] - least[k]) + (k === 1 ? 0.25 : 0)) as Vec3));
}

/** A Blender tree (tree-review/generate.py): x, y, z, u, v a corner, z up, 1 high. Its leaves are cards of four corners. */
function blenderTree(name: string): { wood: Mesh; cards: Card[]; trunk: number[][] } {
  const mesh = (part: string): Mesh => {
    const read = (file: string) => { const b = readFileSync(join(REVIEW, name, file)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
    const v = new Float32Array(read(`${part}.vertices`)), corners = Array.from({ length: v.length / 5 }, (_, i) => v.subarray(i * 5, i * 5 + 5));
    return { at: corners.map(([x, y, z]) => [x, z, -y]), uv: corners.map((c) => [c[3], 1 - c[4]]), index: [...new Uint32Array(read(`${part}.indices`))] };
  };
  const leaves = mesh('rect1');
  const cards = pieces(leaves).map(({ triangles }): Card => {
    const corners = [...new Set(triangles.flatMap((t) => leaves.index.slice(t, t + 3)))];
    const corner = (u: number, v: number) => {
      const found = corners.find((i) => Math.abs(leaves.uv[i][0] - u) < 0.01 && Math.abs(leaves.uv[i][1] - v) < 0.01);
      if (found === undefined) throw new Error(`${name}: a leaf card without a whole picture`);
      return leaves.at[found];
    };
    const [foot, right, left] = [corner(0, 1), corner(1, 1), corner(0, 0)];
    return { at: scale(add(right, left), 0.5), right: scale(sub(right, foot), 0.5), up: scale(sub(left, foot), 0.5), crop: [0, 0, 1, 1] };
  });
  const solids = JSON.parse(readFileSync(join(REVIEW, name, 'solids.json'), 'utf8')) as Record<string, { wood: number[][] }>;
  return { wood: mesh('wood1'), cards, trunk: solids[name].wood };
}

/** One of the game's kinds (trees.glb), 1 high. Its clumps of leaves face the camera; here two cards or three cross in each. */
function gameTree(kind: TreeKind, each: number): { wood: Mesh; cards: Card[]; trunk: number[][] } {
  const file = readFileSync(join(GAME, 'trees.glb')), json = file.readUInt32LE(12), { nodes, meshes, accessors, bufferViews } = JSON.parse(file.toString('utf8', 20, 20 + json)) as {
    nodes: { name: string; mesh: number }[]; meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
    accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[]; bufferViews: { byteOffset?: number; byteStride?: number }[];
  };
  const info = JSON.parse(readFileSync(join(GAME, 'trees.json'), 'utf8')) as { barkU: number; crops: { sprigs: [number, number, number, number][] } };
  const { height, wood: trunk } = treeSolids(kind);
  const mesh = (part: string) => {
    const { attributes, indices } = meshes[nodes.find((n) => n.name === `${part}_${kind}`)!.mesh].primitives[0];
    const read = (index: number, width: number) => {
      const a = accessors[index], view = bufferViews[a.bufferView], from = 28 + json + (view.byteOffset ?? 0) + (a.byteOffset ?? 0), bytes = a.componentType === 5126 ? 4 : 2;
      return Array.from({ length: a.count }, (_, i) => Array.from({ length: width }, (__, k) => {
        const at = from + i * (view.byteStride ?? width * bytes) + k * bytes;
        return bytes === 4 ? file.readFloatLE(at) : file.readUInt16LE(at);
      }));
    };
    const at = read(attributes.POSITION, 3).map((p) => scale(p as Vec3, 1 / height));
    return { at, uv: read(attributes.TEXCOORD_0, 2) as [number, number][], index: read(indices, 1).flat(), far: attributes.TEXCOORD_1 === undefined ? [] : read(attributes.TEXCOORD_1, 2) };
  };
  const wood = mesh('trunk'), from = info.barkU + 0.01, clumps = mesh('clusters');
  // The bark's strip of the atlas, to the photo 3 times round (vegetation.ts, treeGeometry).
  wood.uv = wood.uv.map(([u, v]) => [((u - from) / (0.99 - from)) * 3, v * 2.8]);
  let turn = 1;
  const list = pieces(clumps), order = list.map((p) => p.triangles);
  const cards = list.flatMap(({ triangles }): Card[] => {
    const corners = [...new Set(triangles.flatMap((t) => clumps.index.slice(t, t + 3)))];
    const middle = scale(corners.reduce<Vec3>((sum, i) => add(sum, clumps.at[i]), [0, 0, 0]), 1 / corners.length);
    const u = Math.min(...corners.map((i) => clumps.uv[i][0])), v = Math.min(...corners.map((i) => clumps.uv[i][1])), crop = info.crops.sprigs[Math.round(2 * u + 4 * v)];
    const half = Math.max(...corners.map((i) => Math.hypot(...clumps.far[i]))) / Math.SQRT2 / height;
    let wide = half * (crop[2] - crop[0]), tall = half * (crop[3] - crop[1]);
    // Clumps that face the camera hide gaps and strays that cards do not: the conifer's go evenly round a cone, smaller
    // near its point, and the tall tree's that stand off come in.
    if (kind === 'spruce') {
      const place = order.indexOf(triangles), down = (place / order.length) ** 0.75, out = (0.01 + 0.26 * down) * (place % 3 ? 1 : 0.5);
      middle.splice(0, 3, Math.cos(place * 2.4) * out, 0.95 - 0.85 * down, Math.sin(place * 2.4) * out);
      wide *= 0.6 + 0.65 * down;
      tall *= 0.6 + 0.65 * down;
    } else if (kind === 'tall') {
      const pull = Math.min(1, 0.24 / Math.hypot(middle[0], middle[2]));
      middle.splice(0, 3, middle[0] * pull, middle[1], middle[2] * pull);
    }
    return Array.from({ length: each }, (_, k): Card => {
      // Upright cards crossing, each clump turned its own way, and a third lying.
      const a = (turn += k ? Math.PI / 2 : 2.4), right: Vec3 = [Math.cos(a) * wide, 0, Math.sin(a) * wide];
      return { at: middle, right, up: k < 2 ? [0, tall, 0] : [-Math.sin(a) * tall, 0, Math.cos(a) * tall], crop: [u + crop[0] / 2, v + crop[1] / 2, u + crop[2] / 2, v + crop[3] / 2] };
    });
  });
  return { wood, cards, trunk: trunk.map((w) => w.map((n) => n / height)) };
}

// Files ------------------------------------------------------------------------------------------

/** A .glb of these meshes, a node each. */
function glb(meshes: Record<string, Mesh & { normals: Vec3[] }>): Uint8Array {
  const chunks: Buffer[] = [], accessors: object[] = [], bufferViews: object[] = [];
  let length = 0;
  const put = (type: string, numbers: number[], count: number, limits: object = {}) => {
    const data = Buffer.from(type === 'SCALAR' ? Uint32Array.from(numbers).buffer : Float32Array.from(numbers).buffer);
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.length });
    accessors.push({ bufferView: bufferViews.length - 1, componentType: type === 'SCALAR' ? 5125 : 5126, count, type, ...limits });
    chunks.push(data);
    length += data.length;
    return accessors.length - 1;
  };
  const list = Object.entries(meshes).map(([name, { at, uv, normals, index }]) => {
    const [min, max] = [Math.min, Math.max].map((f) => [0, 1, 2].map((k) => at.reduce((v, p) => f(v, Math.fround(p[k])), Math.fround(at[0][k]))));
    return { name, primitives: [{ attributes: { POSITION: put('VEC3', at.flat(), at.length, { min, max }), NORMAL: put('VEC3', normals.flat(), at.length), TEXCOORD_0: put('VEC2', uv.flat(), at.length) }, indices: put('SCALAR', index, index.length) }] };
  });
  const text = JSON.stringify({
    asset: { version: '2.0', generator: 'f-light forest-trees' }, scene: 0, scenes: [{ nodes: list.map((_, i) => i) }], nodes: list.map(({ name }, mesh) => ({ name, mesh })), meshes: list,
    accessors, bufferViews, buffers: [{ byteLength: length }],
  });
  const json = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4)), head = Buffer.alloc(20), middle = Buffer.alloc(8);
  [0x46546c67, 2, 28 + json.length + length, json.length, 0x4e4f534a].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  [length, 0x004e4942].forEach((n, i) => middle.writeUInt32LE(n, i * 4));
  return Buffer.concat([head, json, middle, ...chunks]);
}

const round = (v: number) => Number(v.toFixed(3)) + 0;

function make(id: string, { spanish, height, from, leaves, colour, crown }: Tree) {
  const tree = (each: number) => ('game' in from ? gameTree(from.game, each) : blenderTree(from.blender)), high = tree(3), low = tree(2);
  const tall = (m: Mesh): Mesh => ({ ...m, at: m.at.map((p) => scale(p, height)) });
  const woodHigh = tall(limbs(high.wood, WOOD)), woodLow = tall(limbs(low.wood, LOW_WOOD)), leavesHigh = tall(cardsMesh(high.cards));
  const leavesLow = tall(cardsMesh(fewer(low.cards, Math.floor((LOW - woodLow.index.length / 3) / 2))));
  const all = { woodHigh, leavesHigh, woodLow, leavesLow };
  mkdirSync(IMPORTED_DIR, { recursive: true });
  writeFileSync(join(IMPORTED_DIR, `${id}.glb`), glb(Object.fromEntries(Object.entries(all).map(([name, m]) => [name, { ...m, normals: name.startsWith('wood') ? woodNormals(m) : leafNormals(m) }]))));

  const parts = Object.entries(all).map(([name, { at }]): ModelPart => {
    const [least, most] = [Math.min, Math.max].map((f) => [0, 1, 2].map((k) => at.reduce((v, p) => f(v, p[k]), at[0][k])));
    const middle = least.map((v, k) => round((v + most[k]) / 2)) as Vec3;
    return {
      id: name, shape: 'mesh', detail: name.endsWith('Low') ? 'low' : 'high', at: [-middle[0] + 0, middle[1], middle[2]], size: least.map((v, k) => round(most[k] - v)) as Vec3,
      piece: `${id}.glb/${name}`, material: name.startsWith('wood') ? 'bark' : 'leaves',
    };
  });
  // Solid: the trunk to the middle of the crown, and the crown within its outermost leaves. Nobody sees these.
  const [, y, z] = parts[1].at!, [wide, deepUp, deep] = (parts[1] as { size: Vec3 }).size, x = parts[1].at![0], [, , , foot] = high.trunk[1] ?? high.trunk[0];
  const hidden = { solid: true, seen: 'never', detail: 'high' } as const;
  if (y - deepUp / 2 > 0.3) parts.push({ id: 'hitTrunk', shape: 'cylinder', at: [0, round(y / 2), 0], radius: round(foot * height), topRadius: round(foot * height * 0.6), height: round(y), material: 'bark', ...hidden });
  parts.push(crown === 'cone'
    ? { id: 'hitCrown', shape: 'cylinder', at: [x, y, z], radius: round((wide + deep) / 4 * 0.85), topRadius: 0.05, height: round(deepUp * 0.96), material: 'leaves', ...hidden }
    : { id: 'hitCrown', shape: 'sphere', at: [x, y, z], radius: round(deepUp * 0.43), stretch: [round(wide / deepUp), 1, round(deep / deepUp)], material: 'leaves', ...hidden });

  const bark: ModelMaterial = { colour: 'blender' in from && from.blender.startsWith('P') ? '#a09890' : '#c8c0b8', rough: 0.95, texture: { file: pictureFile('oakBark')!, size: 1 } };
  const model = parseModel({
    version: MODEL_VERSION, id, category: 'forest', source: { origin: 'own', licence: 'own', file: `${id}.glb` }, placing: { surface: 'tree' },
    materials: { bark, leaves: { colour, rough: 0.9, bothSides: true, texture: { file: pictureFile(leaves)!, size: 1, cutout: true } } }, parts,
  });
  saveModel(dirs, id, modelToJson(model), spanish);
  console.log(`${id}: triangles high ${(woodHigh.index.length + leavesHigh.index.length) / 3}, low ${(woodLow.index.length + leavesLow.index.length) / 3}`);
}

help(import.meta.url);
const args = process.argv.slice(2), wanted = args.length ? args : Object.keys(TREES);
for (const id of wanted) if (!Object.hasOwn(TREES, id)) throw new Error(`no tree ${id}: ${Object.keys(TREES).join(', ')}`);
for (const id of new Set(['oakBark', ...wanted.map((w) => TREES[w].leaves)])) {
  const bytes = await PICTURES[id].make(), old = pictureFile(id);
  if (old) writeFileSync(join(SURFACES_DIR, old), bytes); else addSurface(dirs, id, bytes, PICTURES[id].page);
}
for (const id of wanted) make(id, TREES[id]);
