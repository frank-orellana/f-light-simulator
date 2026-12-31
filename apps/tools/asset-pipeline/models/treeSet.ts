// Makes a set of the game's trees from ordinary models: swapping a tree is naming another model and running this
// again (docs/TREES.md, "Tree sets").
//
//   pnpm tree-set <set> [<set> ...]
//
// Reads tree-sets/<set>.json. species: for each species of the maps' trees (and scrub, the low growth of any), which
// kinds it is drawn as and how often, one to another. kinds: any number of them, by any names, in the order of the
// pictures. For each:
//   model      a model of the library (packages/core/src/data/models), or the path of a .glb from this folder
//   tall       how tall, m for a tree 1 m tall (1)
//   wide       how much its model grows sideways, as tall is upwards (as tall)
//   turn       degrees round its trunk (0)
//   sink       how much of the model's height is under the ground, 0 to 1 (0)
//   leaves     which of its materials are leaves, tinted by species and season (those with a cut-out picture)
//   woodTriangles  the most its trunk and limbs get, the largest first (1200)
//
// Writes, in ../data/trees/<set> (or $F_LIGHT_DATA/trees/<set>): near-<level>.glb, what the nearest trees are drawn
// with, for each level of detail (low, medium, high, ultra) that any of the models has and that is lighter than the
// better ones (a .glb has only high); billboards.png, impostor.png and impostor-normal.png, each tree's best
// level seen from all sides; trees.json, which says which levels each tree has; and solids.json, what of each an
// aircraft hits: for the game's own set, packages/core/src/data/trees.json is a copy of it. Then it says what each
// tree costs, and which limits it breaks. To see it: ?tree_set=<set> in dev.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import sharp from 'sharp';
import { help } from '../../../../scripts/help.ts';
import { DETAILS, type Detail } from '../../../../packages/core/src/levels.ts';
import { cross, dot, normalize, sub, type Vec3 } from '../../../../packages/core/src/math.ts';
import { modelMeshes, type PartMesh, type Pieces } from '../../../../packages/core/src/model/mesh.ts';
import { levelsOf, parseModel, type Model } from '../../../../packages/core/src/model/model.ts';
import { forestOf, impostorGrid, type SpeciesKinds, type TreeSolids } from '../../../../packages/core/src/trees.ts';
import { launch } from '../../../web/e2e/game.ts';
import { piecesOf, SURFACES_DIR } from './modelFiles.ts';
import { glbPieces, importGlb } from './readGlb.ts';
import { withoutHiddenLeaves } from './hiddenLeaves.ts';
import { bake, type Baked, type BakeKind, type BakeOptions, type Roof } from './treeBake.ts';
import { glb, largestLimbs, type FileMesh } from './treeMesh.ts';
import { addOutlines, readCover } from './treeOutlines.ts';
import { treeSolid, type Standing } from './treeSolid.ts';

const root = join(import.meta.dirname, '../../../..'), SETS = join(import.meta.dirname, '../tree-sets');
const VIEW = 256, CELL = 96, SIDES = 6, GRID = 8;
/** The least half of a billboard's view, m. */
const FRAME = 0.6;
/** How bright leaves are in the pictures on average, 0 to 1: what the game's tints of species and season are made for. */
const LEAF = 0.715;
/** The largest side of a near model's picture, pixels. */
const PICTURE = 512;

/** What a tree may cost to be drawn near (docs/TREES.md, "Tree sets"). layers: leaf cards over one another, seen from the side. */
const LIMITS = { triangles: 4500, materials: 2, layers: 14, pictures: 4 };

export interface TreeSource {
  model: string; tall?: number; wide?: number; turn?: number; sink?: number;
  leaves?: string[]; woodTriangles?: number;
}
export interface TreeMesh extends FileMesh { leaf: boolean; picture: number }
/** A picture the meshes use: a file's, or plain white; leaves' in grey. */
interface Picture { bytes: Buffer; cutout: boolean }

interface Loaded { model: Model; pieces?: Pieces; surface(file: string): Buffer }

function load(name: string): Loaded {
  if (!name.endsWith('.glb')) {
    const file = join(root, 'packages/core/src/data/models', `${name}.json`);
    if (!existsSync(file)) throw new Error(`no model ${name} in the library`);
    const model = parseModel(JSON.parse(readFileSync(file, 'utf8')));
    return { model, pieces: piecesOf(model), surface: (picture) => readFileSync(join(SURFACES_DIR, picture)) };
  }
  const bytes = readFileSync(resolve(SETS, name)), file = basename(name);
  const { model, pictures } = importGlb(bytes, { id: basename(name, '.glb'), source: { origin: 'own', licence: 'own', file } });
  return { model, pieces: glbPieces(bytes, file), surface: (picture) => Buffer.from(pictures.find((p) => p.name === picture)!.bytes) };
}

const smooth = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
const rgb = (hex: string): Vec3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Vec3;
const luminance = ([r, g, b]: Vec3) => 0.299 * r + 0.587 * g + 0.114 * b;
/** Each triangle's area times its direction. */
const facings = ({ at, index }: Pick<FileMesh, 'at' | 'index'>) =>
  Array.from({ length: index.length / 3 }, (_, t) => { const [a, b, c] = [0, 1, 2].map((k) => at[index[3 * t + k]]); return cross(sub(b, a), sub(c, a)).map((v) => v / 2) as unknown as Vec3; });

/**
 * A tree's meshes, 1 m tall times `tall`, standing at the origin: its wood and its leaves by picture, with the light its
 * crown keeps from each corner in the colours. picture: the number of a material's picture, by its file and whether it is leaves'.
 */
export function treeMeshes(kind: string, source: TreeSource, { model, pieces }: Pick<Loaded, 'model' | 'pieces'>, picture: (file: string | undefined, leaf: boolean) => number, detail: Detail = 'high') {
  const { materials } = model, leaves = source.leaves ?? Object.keys(materials).filter((name) => materials[name].texture?.cutout);
  const parts = modelMeshes(model, detail, pieces).filter((m) => m.seen !== 'never' && m.indices.length);
  if (!parts.some((m) => leaves.includes(m.material))) throw new Error(`${kind}: ${source.model} has no leaves: name their materials in "leaves" (${Object.keys(materials).join(', ')})`);
  const top = parts.reduce((most, m) => m.positions.reduce((v, p, i) => i % 3 === 1 ? Math.max(v, p) : v, most), 0);
  const { sink = 0, turn = 0, tall = 1 } = source, wide = (source.wide ?? tall) / top, up = tall / (top * (1 - sink));
  const c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180), side = (x: number, z: number) => [x * c + z * s, z * c - x * s];
  const place = (p: Vec3): Vec3 => { const [x, z] = side(p[0], p[2]); return [x * wide, (p[1] - sink * top) * up, z * wide]; };

  const byPicture = new Map<string, TreeMesh>();
  for (const part of parts) {
    const leaf = leaves.includes(part.material), { colour, texture } = materials[part.material], paint = rgb(colour), file = texture?.file;
    const key = `${leaf} ${file}`, mesh = byPicture.get(key) ?? { at: [], uv: [], index: [], normals: [], colours: [], leaf, picture: picture(file, leaf) };
    byPicture.set(key, mesh);
    put(mesh, part, leaf ? Array<number>(3).fill(luminance(paint)) as unknown as Vec3 : paint);
  }
  function put(mesh: TreeMesh, { positions, normals, uvs, indices }: PartMesh, paint: Vec3) {
    const from = mesh.at.length;
    for (let i = 0; i < positions.length; i += 3) {
      const [nx, nz] = side(normals[i], normals[i + 2]);
      mesh.at.push(place([positions[i], positions[i + 1], positions[i + 2]]));
      mesh.normals.push(normalize([nx / wide, normals[i + 1] / up, nz / wide]));
      mesh.uv.push([uvs[i / 3 * 2] ?? 0, uvs[i / 3 * 2 + 1] ?? 0]);
      mesh.colours!.push(paint);
    }
    // What is well under the ground is never seen.
    for (let t = 0; t < indices.length; t += 3) if ([0, 1, 2].some((k) => mesh.at[from + indices[t + k]][1] > -0.05)) mesh.index.push(...[0, 1, 2].map((k) => from + indices[t + k]));
  }
  const meshes = [...byPicture.values()].filter((m) => m.index.length);
  const wood = meshes.filter((m) => !m.leaf), all = wood.reduce((sum, m) => sum + m.index.length / 3, 0), most = source.woodTriangles ?? 1200;
  if (all > most) for (const m of wood) m.index = largestLimbs(m, most * m.index.length / 3 / all);

  const crown = meshes.filter((m) => m.leaf).flatMap((m) => m.index.map((i) => m.at[i]));
  const low = [0, 1, 2].map((k) => crown.reduce((v, p) => Math.min(v, p[k]), Infinity)), high = [0, 1, 2].map((k) => crown.reduce((v, p) => Math.max(v, p[k]), -Infinity));
  const middle = low.map((v, k) => (v + high[k]) / 2), half = low.map((v, k) => Math.max(1e-3, (high[k] - v) / 2));
  for (const m of meshes) {
    m.at.forEach((p, i) => {
      if (!m.leaf) { // darker inside the crown
        const dark = 1 - 0.65 * smooth(0, 0.1, p[1] - low[1] + 0.06);
        m.colours![i] = m.colours![i].map((v) => v * dark) as unknown as Vec3;
        return;
      }
      const out = p.map((v, k) => (v - middle[k]) / half[k]) as unknown as Vec3, far = Math.hypot(...out);
      const open = Math.min(1, Math.max(0.4, 0.48 + 0.42 * far + 0.12 * out[1]));
      m.colours![i] = m.colours![i].map((v) => v * open) as unknown as Vec3;
      if (far > 1e-3) m.normals[i] = normalize([out[0] / half[0], out[1] / half[1] + 0.2, out[2] / half[2]]); // as the crown, not each card
    });
  }
  const standing: Standing = { place, wide, up };
  return { meshes, standing, height: tall, roof: { ...roofOf(crown), centre: +middle[1].toFixed(3), half: +half[1].toFixed(3) } };
}

/**
 * The four slopes nearest to a crown as seen from above: how high in the middle, and at the edge of the square it fills.
 * crown: the corners of its leaves, three a triangle.
 */
export function roofOf(crown: Vec3[]): Pick<Roof, 'middle' | 'edge'> {
  const reach = crown.reduce((v, [x, , z]) => Math.max(v, Math.abs(x), Math.abs(z)), 1e-3), across = 32, top = new Map<number, number>();
  const cell = (v: number) => Math.min(across - 1, Math.floor((v / reach + 1) / 2 * across));
  for (let t = 0; t < crown.length; t += 3) {
    const [x, y, z] = [0, 1, 2].map((k) => (crown[t][k] + crown[t + 1][k] + crown[t + 2][k]) / 3), at = cell(z) * across + cell(x);
    top.set(at, Math.max(top.get(at) ?? -Infinity, y));
  }
  // The straight line through height by distance out, least squares.
  const out = (c: number) => Math.abs((c + 0.5) / across * 2 - 1), seen = [...top].map(([at, y]) => [Math.max(out(at % across), out(Math.floor(at / across))), y]);
  const mean = [0, 1].map((k) => seen.reduce((sum, p) => sum + p[k], 0) / seen.length);
  const spread = seen.reduce((sum, [d]) => sum + (d - mean[0]) ** 2, 0), slope = spread ? seen.reduce((sum, [d, y]) => sum + (d - mean[0]) * (y - mean[1]), 0) / spread : 0;
  return { middle: +(mean[1] - slope * mean[0]).toFixed(3), edge: +(mean[1] + slope * (1 - mean[0])).toFixed(3) };
}

type Tree = ReturnType<typeof treeMeshes>;
const trianglesOf = ({ meshes }: Tree, leaf?: boolean) => meshes.reduce((sum, m) => sum + (leaf === undefined || m.leaf === leaf ? m.index.length / 3 : 0), 0);

/** The levels a tree's model has, best last: one that is no lighter than a better one is none. */
export function treeLevels(...[kind, source, loaded, picture]: Parameters<typeof treeMeshes>): [Detail, Tree][] {
  const levels = levelsOf(loaded.model).map((detail): [Detail, Tree] => [detail, treeMeshes(kind, source, loaded, picture, detail)]);
  return levels.filter(([, tree], i) => levels.slice(i + 1).every(([, better]) => trianglesOf(tree) < trianglesOf(better)));
}

/** A picture as the meshes use it: no larger than PICTURE; leaves' in grey, as bright as it gets, for the game's tints. */
async function pictureOf(bytes: Buffer | undefined, leaf: boolean): Promise<Picture> {
  if (!bytes) return { bytes: await sharp({ create: { width: 4, height: 4, channels: 4, background: '#fff' } }).png().toBuffer(), cutout: leaf };
  const small = sharp(bytes).resize({ width: PICTURE, height: PICTURE, fit: 'inside', withoutEnlargement: true });
  if (!leaf) return { bytes: await small.jpeg({ quality: 88 }).toBuffer(), cutout: false };
  const { data, info: { width, height } } = await small.ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  const grey = Float32Array.from({ length: width * height }, (_, i) => data[4 * i + 3] > 127 ? luminance([data[4 * i], data[4 * i + 1], data[4 * i + 2]]) : -1);
  const seen = grey.filter((v) => v >= 0).sort(), most = Math.max(1, seen[Math.floor(seen.length * 0.99)] ?? 255), mean = seen.reduce((sum, v) => sum + v, 0) / Math.max(1, seen.length);
  // Beside the leaves their own brightness, so that no dark or light edge comes in from the empty pixels.
  for (let i = 0; i < grey.length; i++) data.fill(Math.min(255, (grey[i] < 0 ? mean : grey[i]) / most * 255), 4 * i, 4 * i + 3);
  return { bytes: await sharp(data, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer(), cutout: true };
}

const packed = (numbers: Float32Array | Uint32Array) => Buffer.from(numbers.buffer).toString('base64');
const forBake = (meshes: TreeMesh[]) => meshes.map(({ at, normals, uv, colours, index, picture, leaf }) => ({
  vertices: packed(Float32Array.from(at.flatMap((p, i) => [...p, ...normals[i], ...uv[i], ...colours![i]]))), indices: packed(Uint32Array.from(index)), picture, leaf,
}));

/** Leaf cards over one another, seen from the side: their area over the area the tree covers, m². */
function layersOf(meshes: TreeMesh[], covered: number) {
  let area = 0;
  for (let i = 0; i < SIDES; i++) {
    const dir: Vec3 = [Math.sin(i * Math.PI / SIDES), 0, Math.cos(i * Math.PI / SIDES)];
    for (const m of meshes) if (m.leaf) for (const f of facings(m)) area += Math.abs(dot(f, dir)) / SIDES;
  }
  return area / covered;
}

/** Packs all cutout leaf pictures referenced strictly with [0, 1] UVs into one power-of-two atlas and remaps UVs. */
export async function packLeafAtlas(meshesByTree: TreeMesh[][], images: Picture[]): Promise<void> {
  const allMeshes = meshesByTree.flat();
  const refs = new Map<number, TreeMesh[]>();
  for (const m of allMeshes) {
    const list = refs.get(m.picture) ?? [];
    list.push(m);
    refs.set(m.picture, list);
  }
  const inUnit = ([u, v]: [number, number]) => u >= -1e-4 && u <= 1 + 1e-4 && v >= -1e-4 && v <= 1 + 1e-4;
  const packable = [...refs.entries()]
    .filter(([pic, meshes]) => images[pic]?.cutout && meshes.every((m) => m.leaf && m.uv.every(inUnit)))
    .map(([pic]) => pic)
    .sort((a, b) => a - b);
  if (packable.length < 2) return;

  const n = packable.length;
  const cols = 1 << Math.ceil(Math.log2(Math.ceil(Math.sqrt(n))));
  const rows = 1 << Math.ceil(Math.log2(Math.ceil(n / cols)));
  const metas = await Promise.all(packable.map((pic) => sharp(images[pic].bytes).metadata()));
  const maxDim = Math.max(...metas.map((m) => Math.max(m.width ?? 0, m.height ?? 0)));
  const cap = Math.min(Math.max(maxDim, 4), Math.floor(1024 / Math.max(cols, rows)));
  const cell = Math.max(1, 1 << Math.floor(Math.log2(cap)));
  const width = cols * cell, height = rows * cell;
  const inputs = await Promise.all(packable.map(async (pic, slot) => {
    const col = slot % cols, row = Math.floor(slot / cols);
    const input = await sharp(images[pic].bytes).ensureAlpha().resize(cell, cell, { fit: 'fill' }).png().toBuffer();
    return { input, left: col * cell, top: row * cell };
  }));
  const atlas = await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(inputs)
    .png({ compressionLevel: 9 })
    .toBuffer();

  const atlasPic = images.push({ bytes: atlas, cutout: true }) - 1;
  const slotOf = new Map(packable.map((pic, slot) => [pic, slot]));
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  for (const m of allMeshes) {
    const slot = slotOf.get(m.picture);
    if (slot === undefined) continue;
    const col = slot % cols, row = Math.floor(slot / cols);
    m.uv = m.uv.map(([u, v]) => [(col + clamp01(u)) / cols, (row + clamp01(v)) / rows]);
    m.picture = atlasPic;
  }
}

async function makeSet(name: string, page: { evaluate(f: typeof bake, options: BakeOptions): Promise<Baked> }) {
  const file = join(SETS, `${name}.json`);
  if (!/^[\w-]+$/.test(name) || !existsSync(file)) throw new Error(`no ${file}`);
  const { kinds: sources, species } = JSON.parse(readFileSync(file, 'utf8')) as { kinds: Record<string, TreeSource>; species: SpeciesKinds };
  const kinds = Object.keys(sources), models = kinds.map((kind) => load(sources[kind].model));
  forestOf(kinds, [], species); // throws at a kind there is none of
  const pictures: Promise<Picture>[] = [], numbers = new Map<string, number>();
  const levels = kinds.map((kind, k) => {
    const loaded = models[k];
    return treeLevels(kind, sources[kind], loaded, (surface, leaf) => {
      const bytes = surface ? loaded.surface(surface) : undefined, key = `${leaf} ${bytes?.toString('base64') ?? ''}`;
      if (!numbers.has(key)) numbers.set(key, pictures.push(pictureOf(bytes, leaf)) - 1);
      return numbers.get(key)!;
    });
  });
  // The pictures are of each tree's best level.
  const trees = levels.map((of) => of.at(-1)![1]);
  const images = await Promise.all(pictures), points = levels.flat().flatMap(([, { meshes }]) => meshes.flatMap((m) => m.index.map((i) => m.at[i])));
  const farthest = (f: (p: Vec3) => number) => points.reduce((v, p) => Math.max(v, f(p)), 0);
  const frame = +Math.max(FRAME, farthest(([x, y, z]) => Math.max(Math.hypot(x, z), Math.abs(y - 0.5)))).toFixed(3), radius = +(0.97 * farthest(([x, y, z]) => Math.hypot(x, y - 0.5, z))).toFixed(4);

  const shade = (k: number, by: number) => { for (const m of levels[k].flatMap(([, tree]) => tree.meshes)) if (m.leaf) m.colours = m.colours!.map((c) => c.map((v) => v * by) as unknown as Vec3); };
  const [impostorCols, impostorRows] = impostorGrid(kinds.length);
  const draw = () => page.evaluate(bake, {
    kinds: trees.map(({ meshes, roof }): BakeKind => ({ meshes: forBake(meshes), roof })),
    pictures: images.map((p) => p.bytes.toString('base64')), view: VIEW, cell: CELL, sides: SIDES, grid: GRID, impostorCols, impostorRows, frame, radius,
  });
  trees.forEach((_, k) => shade(k, 0.5)); // dim enough that nothing is cut off at white
  (await draw()).leaves.forEach((bright, k) => shade(k, LEAF / bright));
  const baked = await draw();
  // The pictures are of all of a tree. Its models leave out what of it others hide.
  const covers = await Promise.all(images.map((p) => p.cutout ? readCover(p.bytes) : undefined));
  for (const of of levels) for (const [, tree] of of) tree.meshes = withoutHiddenLeaves(tree.meshes, (picture) => covers[picture]!);
  await packLeafAtlas(levels.flatMap((of) => of.map(([, tree]) => tree.meshes)), images);

  const out = join(process.env.F_LIGHT_DATA || join(root, '../data'), 'trees', name);
  mkdirSync(out, { recursive: true });
  for (const [image, { width, height, data }] of Object.entries(baked.images)) {
    const picture = sharp(Buffer.from(data, 'base64'), { raw: { width, height, channels: 4 } });
    if (image === 'impostor-normal') picture.removeAlpha(); // the impostor's own says where the tree is
    // The same pixels either way: which is smaller depends on the picture, by up to a quarter.
    const files = await Promise.all([false, true].map((adaptiveFiltering) => picture.clone().png({ compressionLevel: 9, adaptiveFiltering }).toBuffer()));
    writeFileSync(join(out, `${image}.png`), files[0].length <= files[1].length ? files[0] : files[1]);
  }
  console.log(`${name}: ${out}`);
  for (const level of DETAILS) {
    const path = join(out, `near-${level}.glb`), of = levels.map((has) => has.find(([l]) => l === level)?.[1].meshes ?? []);
    rmSync(path, { force: true });
    if (!of.flat().length) continue;
    const used = [...new Set(of.flat().map((m) => m.picture))];
    const near = glb(Object.fromEntries(of.flatMap((meshes, k) => meshes.map((m, i) => [`${m.leaf ? 'leaves' : 'wood'}_${kinds[k]}_${i}`, forFile({ ...m, picture: used.indexOf(m.picture) })]))), used.map((i) => images[i]));
    writeFileSync(path, near);
    console.log(`  near-${level}.glb ${(near.length / 1e6).toFixed(1)} MB, ${used.length} pictures${used.length > LIMITS.pictures ? `: OVER ${LIMITS.pictures}` : ''}`);
  }
  writeFileSync(join(out, 'trees.json'), JSON.stringify({ kinds, heights: trees.map((tree) => tree.height), species, sides: SIDES, grid: GRID, centre: [0, 0.5, 0], radius, frame, near: Object.fromEntries(kinds.map((kind, k) => [kind, levels[k].map(([level]) => level)])), crops: baked.crops, tops: baked.tops }));
  await addOutlines(out);
  const solid = await Promise.all(models.map(({ model, surface }, k) => treeSolid(model, trees[k].standing, trees[k].height, surface)));
  const solids: TreeSolids = { kinds: Object.fromEntries(kinds.map((kind, k) => [kind, solid[k]])), species };
  writeFileSync(join(out, 'solids.json'), `${JSON.stringify(solids)}\n`);
  solid.forEach(({ wood, leaves }, k) => { if (!wood.length || !leaves.length) console.log(`  ${kinds[k]}: ${wood.length ? 'NO LEAVES' : 'NO WOOD'} TO HIT: only a library model's tubes and bunches of leaves are solid`); });

  levels.forEach((of, k) => of.forEach(([level, tree]) => {
    const { meshes } = tree, layers = layersOf(meshes, baked.covered[k] * (2 * frame) ** 2);
    const over = [
      trianglesOf(tree) > LIMITS.triangles && `over ${LIMITS.triangles} triangles`, meshes.length > LIMITS.materials && `over ${LIMITS.materials} materials`,
      layers > LIMITS.layers && `over ${LIMITS.layers} layers of leaves`, Math.abs(baked.leaves[k] - LEAF) > 0.03 && `leaves ${baked.leaves[k].toFixed(2)} bright, not ${LEAF}`,
    ].filter(Boolean).join(', ');
    console.log(`  ${kinds[k].padEnd(7)}${sources[kinds[k]].model.padEnd(16)}${level.padEnd(7)}${trianglesOf(tree, false)} triangles of wood, ${trianglesOf(tree, true)} of leaves, ${meshes.length} materials, ${layers.toFixed(1)} layers of leaves${over && `: ${over.toUpperCase()}`}`);
  }));
}

/** As a .glb has it: x the other way, only the corners its triangles use. */
function forFile({ at, uv, normals, colours, picture, index }: TreeMesh): FileMesh {
  const out: Required<FileMesh> = { at: [], uv: [], normals: [], colours: [], index: [], picture }, moved = new Map<number, number>();
  for (let t = 0; t < index.length; t += 3) for (const i of [index[t], index[t + 2], index[t + 1]]) {
    if (!moved.has(i)) {
      moved.set(i, out.at.push([-at[i][0], at[i][1], at[i][2]]) - 1);
      out.uv.push(uv[i]); out.normals.push([-normals[i][0], normals[i][1], normals[i][2]]); out.colours.push(colours![i]);
    }
    out.index.push(moved.get(i)!);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  help(import.meta.url);
  const names = process.argv.slice(2);
  if (!names.length) throw new Error('which set? A file of tree-sets/, without .json');
  const browser = await launch();
  try {
    const page = await browser.newPage();
    for (const name of names) await makeSet(name, page);
  } finally {
    await browser.close();
  }
}
