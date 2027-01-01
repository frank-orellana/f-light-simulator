// The world's ground around the camera, beyond the map's own: terrain tiles on the world grid
// (core worldTiles.ts, baked by geodata: pnpm world-terrain) and matching imagery tiles
// (pnpm world-imagery -> tiles/imagery/z/x/y.jpg) fetched as the camera moves, fine nearby and
// coarse far away. Until a tile has loaded, its nearest loaded parent stands in (never both, so
// they do not overlap). Where the map has terrain of its own, it is drawn instead: world terrain
// tiles leave out their triangles inside it, while streamed imagery tiles also paint onto a shared
// worldBase texture blended beneath the map's close-in photos (groundMaterial.ts) so the ground
// transitions seamlessly without a green void.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { applyPoiFlatten, type FieldMap } from '@f-light/core/map';
import { FLAT, layOnMesh, rtinFor, type GridMesh } from '@f-light/core/rtin';
import { GroundBuilder, type GridGround } from '@f-light/core/groundBuilder';
import { decodeTerrain, terrainHeight, terrainReach, type TerrainChunk } from '@f-light/core/terrain';
import {
  ancestorTile, COARSE_ZOOMS, MAX_TERRAIN_ZOOM, TILE_K, sampleSubChunk, skirtDepth, tileName, tileRect, WORLD_TILES, type DetailZone, type TileChoice, type TileKey, type TileRect,
} from '@f-light/core/worldTiles';
import { TileTree, type TileNode } from '@f-light/core/tileTree';
import type { FarVersion } from '@f-light/core/terrainMesh';
import { cityZones, isWithin } from '@f-light/core/cityModels';
import type { SceneryDetail, Season } from '@f-light/core/settings';
import { GRASS, SEA, SEA_LEVEL, type WorldBaseTexture } from './groundMaterial';
import { detailTile, detailWorld } from './groundDetail';
import { setBack, slopeBack } from './groundOffset';
import { noShine } from './noShine';
import { photoTexture, readPhoto } from './photoTexture';
import { createPhotoPainter, type PhotoCanvas, type PlacedPhoto } from './photoPainter';
import { photoChain, windowTakes } from './photoChain';
import { createWorldWater } from './worldWater';
import { reportMissing } from '../platform/errors';
import { askPlace } from '../platform/placeFiles';
import { isTile } from './isTile';
import { fetchPhoto, fetchTileFile, isDue, later, type Asked } from './worldFiles';
import { createBatch, type Hooks } from './batch';
import { fillGround, pickFar } from './farGround';
import type { BuildQueue } from './buildQueue';
import type { GroundPart } from './onGround';

/** Seconds between choosing tiles: the camera moves little in between. */
const EVERY = 0.5;
/**
 * Tiles kept loaded (shown or not) before the least recently wanted are dropped. Never one wanted
 * now, however many those are: it would load again at once, and every one after it, for ever.
 */
const KEEP = 160;
const KEEP_IMAGERY = 200;
/** Resolution of the composite worldBase texture draped under the map's own terrain. */
const BASE_PX = 2048;
/**
 * Over a city on the map's own terrain, past its own photos, two sharper windows go with the camera:
 * half their side (m), the finest photos worth painting on them, and their pixels (Low and Medium, more).
 * The base is 7 m a pixel at KBOS.
 */
const SHARP = [{ half: 1600, zoom: 15, px: [1024, 2048] }, { half: 400, zoom: 16, px: [1024, 1024] }];
/** Seconds between painting one again as photos come in: each time its smaller copies are made anew. */
const SHARP_EVERY = 0.4;
/** The windows of a map whose ground's own photos are such tiles; zoom: the finest that shows, at least a texel for each of theirs. */
const WINDOWS = [{ half: 1600, zoom: 15 }, { half: 400, zoom: 17 }, { half: 100, zoom: Infinity }];
/** Maps this near a city have its sharp ground, m. */
const CITY_REACH = 30_000;
/** On Ultra the ground (its shape and its photo) is as fine this many times farther away. */
const ULTRA_SPLIT = 1.6;
/**
 * Beside a map's own terrain the tiles' ground eases into its edge over this many metres: the
 * two are measured apart and met with a step (up to 2.7 m at Marshfield).
 */
const EDGE_BLEND = 250;
/**
 * A tile far away is drawn with fewer triangles, off by up to this share of its side: from where a
 * tile does not split any more (1.5 of its sides) that is less than a pixel of a phone.
 */
const FAR_ERROR = 1 / 900;
/** A tunnel's first mouth is no farther from a tile that it cuts, m. */
const NEAR_BORE = 4000;
/** Its versions: off by so many times that, for so many times as far away. */
const FAR_TIMES = [3, 1];

/** Where in the photo a tile's own part of it is: its corner, and its share of the side. */
class PhotoAt extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'PhotoAt', 231, { PHOTO_AT: false });
    this._enable(true);
  }
  override getClassName() { return 'PhotoAt'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.PHOTO_AT = true; }
  override getUniforms() { return { externalUniforms: ['photoAt'] }; }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    return shaderType !== 'vertex' ? null : {
      CUSTOM_VERTEX_DEFINITIONS: 'uniform vec3 photoAt;',
      CUSTOM_VERTEX_MAIN_END: 'vMainUV1 = uv * photoAt.z + photoAt.xy;',
    };
  }
}

interface Loaded extends Asked {
  tile: TileNode;
  status: 'loading' | 'ok' | 'missing';
  /** Its file is here, though its mesh may still be waiting to be built: finer tiles may be asked for. */
  arrived?: boolean;
  /** Zoom level of the coarse ancestor (6 or 3) if this z9 mesh was synthesized as a fallback. */
  coarseZoom?: number;
  mesh?: Mesh;
  chunk?: TerrainChunk;
  hasGeometry?: boolean;
  /** Not all of it is the sea's surface. */
  land?: boolean;
  pick?: Hooks['pick'];
  imageryKey?: string;
  used: number;
  /** The last time tiles were chosen (chosen) that it was among those to show. */
  shown: number;
}

interface CoarseTerrainEntry extends Asked {
  tile: TileKey;
  status: 'loading' | 'ok' | 'missing';
  chunk?: TerrainChunk;
}

interface ImageryEntry extends Asked {
  tile: TileKey;
  status: 'loading' | 'ok' | 'missing';
  /** Its file is here, though not decoded yet: finer photos may be asked for. */
  arrived?: boolean;
  texture?: Texture;
  /** The file of a photo that is only painted: its texture is there while something it is painted on needs it. */
  file?: Blob;
  unpacking?: boolean;
  overlapsBase: boolean;
  used: number;
}

/** A tile's heights, level at airports and eased into the map's own terrain. */
function heightsFor(map: FieldMap, tile: TileKey, { size, heights }: TerrainChunk, skip: number) {
  const r = tileRect(map.origin!, tile), base = map.origin!.elevation, max = size - 1;
  const dx = (r.x1 - r.x0) / max, dz = (r.z1 - r.z0) / max;
  const flattenPois = tile.z <= MAX_TERRAIN_ZOOM && !map.terrain && map.pois?.length ? map.pois : undefined;
  let meshHeights = heights;
  if (flattenPois) {
    // Pad flatten radius by the tile's grid cell diagonal so coarse z9 triangles (~1 km cells)
    // overlapping an airport have all three vertices levelled and never slope up through runways.
    const pad = Math.hypot(dx, dz);
    const cell = Math.max(dx, dz);
    const paddedPois = flattenPois.map((p) => (
      p.flatten === undefined ? p : { ...p, radius: p.radius + pad, blend: Math.max(p.blend ?? 300, cell) }
    ));
    meshHeights = new Float32Array(size * size);
    for (let rw = 0; rw < size; rw++) {
      const z = r.z0 + rw * dz;
      for (let c = 0; c < size; c++) {
        const idx = rw * size + c;
        meshHeights[idx] = applyPoiFlatten(paddedPois, r.x0 + c * dx, z, heights[idx] - base) + base;
      }
    }
  }
  // Eased into the map's terrain (EDGE_BLEND). Only on the tiles that load (to z15): finer ones
  // are cut from those, so they have it already, and the physics stands on the same ground.
  const terrain = map.terrain;
  if (terrain && skip > 0 && tile.z <= MAX_TERRAIN_ZOOM && r.x0 < skip + EDGE_BLEND && r.x1 > -skip - EDGE_BLEND
    && r.z0 < skip + EDGE_BLEND && r.z1 > -skip - EDGE_BLEND) {
    const from = meshHeights, edge = skip - 0.01;
    meshHeights = new Float32Array(size * size);
    for (let rw = 0; rw < size; rw++) {
      const z = r.z0 + rw * dz, ez = Math.min(edge, Math.max(-edge, z));
      for (let c = 0; c < size; c++) {
        const x = r.x0 + c * dx, ex = Math.min(edge, Math.max(-edge, x)), idx = rw * size + c;
        const t = Math.min(1, Math.hypot(x - ex, z - ez) / EDGE_BLEND), keep = t * t * (3 - 2 * t);
        meshHeights[idx] = keep === 1 ? from[idx] : from[idx] + (terrainHeight(terrain, ex, ez) + base - from[idx]) * (1 - keep);
      }
    }
  }
  return meshHeights;
}

/** Adds a grid's triangles, a thousand at a time (buildQueue.ts, Job). */
function* adding(builder: GroundBuilder, grid: GridMesh) {
  for (let t = 0; t < grid.triangles.length; t += 3000) {
    builder.add(grid, t, t + 3000);
    yield;
  }
}

/** A tile's ground as a mesh placed at its centre; triangles inside skip (the map's own terrain) left out. */
function* tileMesh(scene: Scene, material: StandardMaterial, map: FieldMap, tile: TileKey, chunk: TerrainChunk, skip: number, builds: BuildQueue) {
  const r = tileRect(map.origin!, tile), base = map.origin!.elevation;
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  const { size, heights } = chunk, max = size - 1;
  const dx = (r.x1 - r.x0) / max, dz = (r.z1 - r.z0) / max;
  const meshHeights = heightsFor(map, tile, chunk, skip);
  yield;
  const rtin = rtinFor(size), far = (r.x1 - r.x0) * FAR_ERROR, errors = rtin.errors(meshHeights, FLAT + 0.01);
  yield;
  const fine = rtin.mesh(errors, FLAT + 0.01);
  yield;
  // What the physics stands on is the mesh, not the heights it was made from, up to 2 cm off: a whoop's lens is that high.
  const stood = new Float32Array(meshHeights);
  for (let k = 0; k < fine.triangles.length; k += 3000) {
    layOnMesh(meshHeights, stood, size, fine, k, k + 3000);
    yield;
  }
  // Skirts hang below the tile's edges, deeper on coarser tiles, whose neighbours disagree more.
  const shape: GridGround = {
    rect: r, size, heights: meshHeights, base, skirt: skirtDepth(r.x1 - r.x0, size), skip,
    colour: { heights, sea: SEA_LEVEL, below: SEA.asArray(), above: GRASS.asArray() },
  };
  const bores = map.world?.bores.filter((b) => b.x > r.x0 - NEAR_BORE && b.x < r.x1 + NEAR_BORE && b.z > r.z0 - NEAR_BORE && b.z < r.z1 + NEAR_BORE) ?? [];
  const builder = GroundBuilder.take(shape);
  yield* adding(builder, fine);
  yield;
  builder.cut(0, bores);
  const part = builder.done(), mesh = new Mesh(`world ${tileName(tile)}`, scene);
  fillGround(mesh, part);
  mesh.position.set(cx, 0, cz);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  const hasGeometry = part.indices.length > 0;
  const pick = pickFar(mesh, far, builds, function* () {
    // As exact as ever beside the map's own terrain: larger triangles reach farther in under it, and showed through.
    const edge = skip + EDGE_BLEND, beside = skip > 0 && r.x0 <= edge && r.x1 >= -edge && r.z0 <= edge && r.z1 >= -edge;
    const exact = beside ? Float32Array.from(meshHeights, (_, i) => (
      Math.abs(r.x0 + (i % size) * dx) <= edge && Math.abs(r.z0 + Math.floor(i / size) * dz) <= edge ? 1 / (FLAT + 0.01) : 0)) : undefined;
    const builder = GroundBuilder.take(shape), versions: FarVersion[] = [];
    for (const times of FAR_TIMES) {
      const start = builder.indexCount, error = far * times;
      const errors = rtin.errors(meshHeights, error, exact?.map((w) => Math.max(1, w * error)));
      yield;
      yield* adding(builder, rtin.mesh(errors, error));
      yield;
      builder.cut(start, bores);
      versions.push({ error, start, count: builder.indexCount - start });
    }
    return { ...builder.done(), versions };
  });
  return { mesh, pick, hasGeometry, chunk: { size, heights: stood } };
}

/** A square of ground with the photos over it painted on it; next: where it goes once those are there; fresh: photos that came since. */
interface PaintedGround {
  canvas: PhotoCanvas; texture: Texture; x: number; z: number; half: number; ready: boolean;
  next: { x: number; z: number }; fresh: TileKey[]; zoom: number;
}

const within = (t: TileKey, over: TileKey) => t.z >= over.z && t.x >> (t.z - over.z) === over.x && t.y >> (t.z - over.z) === over.y;

const WORLD_BACK = 42, WORLD_SLOPE = 3;

export function createWorldTerrain(scene: Scene, builds: BuildQueue, onCoversOrigin?: (covered: boolean) => void) {
  const material = new StandardMaterial('worldGround', scene);
  material.diffuseColor = Color3.White(); // the vertices' colours
  material.specularColor = Color3.Black();
  noShine(material);
  const water = createWorldWater(scene, builds);
  water.shade(material);
  detailWorld(material);
  setBack(material, WORLD_SLOPE, WORLD_BACK); // farthest ground tier: behind local terrain (+36), aprons (+30), taxiways, runways, and buildings (0)
  material.freeze();
  // Those with a photo: one material too, each tile's photo set as it is drawn (PhotoAt).
  const photoMaterial = new StandardMaterial('worldImg', scene);
  photoMaterial.diffuseColor = Color3.White();
  photoMaterial.specularColor = Color3.Black();
  photoMaterial.diffuseTexture = RawTexture.CreateRGBATexture(new Uint8Array(4).fill(255), 1, 1, scene); // stands for them
  noShine(photoMaterial);
  new PhotoAt(photoMaterial);
  water.shade(photoMaterial);
  detailWorld(photoMaterial);
  setBack(photoMaterial, WORLD_SLOPE, WORLD_BACK);
  photoMaterial.freeze();
  const plain = createBatch('worldGround', scene, { shadow: false, last: true }), photos = createBatch('worldImg', scene, { shadow: false, last: true });
  const loaded = new Map<string, Loaded>();
  const coarseTerrain = new Map<string, CoarseTerrainEntry>();
  const imagery = new Map<string, ImageryEntry>();
  let tiles: TileTree | undefined;
  /** Of each wanted tile, the photos to ask for: photoChain, which looks for each of them by its file's name. */
  let photosOf = new WeakMap<TileNode, readonly TileNode[]>();
  /** How often tiles were chosen, and which are to be shown: a list used again. */
  let chosen = 0;
  const toShow: Loaded[] = [];
  /** Those to be fetched, and with what: tiles or their photos. */
  const ask: [TileNode, (tile: TileNode) => void][] = [];
  let map: FieldMap | undefined, skip = 0, wait = 0, asked = 0, choice: TileChoice = WORLD_TILES, clock = 0, enabled = true, coversOrigin = false;
  const setCoversOrigin = (next: boolean) => {
    if (coversOrigin === next) return;
    coversOrigin = next;
    onCoversOrigin?.(next);
  };
  const painter = createPhotoPainter(scene);
  const paintedGround = (name: string, px: number, half: number, zoom = Infinity): PaintedGround => {
    const canvas = painter.canvas(name, px);
    return { canvas, texture: canvas.texture, x: 0, z: 0, half, ready: false, next: { x: 0, z: 0 }, fresh: [], zoom };
  };
  let base: PaintedGround | undefined;
  let baseHandle: WorldBaseTexture | undefined;
  // Fine photos inside the local terrain have no world meshes. Reuse the three
  // ground samplers as camera-centred windows instead of shrinking them to BASE_PX.
  const windows: PaintedGround[] = [];
  const windowPx = 1024;
  /** Those over a city, on a map with photos of its own, the wider first. */
  const sharp: (PaintedGround & { painted: number })[] = [];
  /** The cities near the map, and those on its own ground, which the windows are for. */
  let cities: DetailZone[] = [], sharpZones: DetailZone[] = [];
  /** Whether a tile's photo is worth painting on the base: finer ones only show in the windows. */
  const inBase = (zoom: number) => zoom <= (sharp.length ? WORLD_TILES.maxZoom : windows.length ? MAX_TERRAIN_ZOOM : Infinity);
  let eyeX = 0, eyeZ = 0;
  let baseFlushTimer: ReturnType<typeof setTimeout> | undefined;

  const parent = (t: TileKey): TileKey => ({ z: t.z - 1, x: t.x >> 1, y: t.y >> 1 });

  /** A tile's heights: the place's own, else the world's; undefined: there are none; rejected: no answer, asked for again later. */
  async function fetchTerrainTile(name: string): Promise<TerrainChunk | undefined> {
    const own = map?.bundledTiles?.get(`tiles/terrain/${name}.bin`);
    if (own) {
      // The world's tile differs by metres: not in place of one that only did not come.
      const res = await askPlace(own).catch(() => askPlace(own));
      if (isTile(res)) return decodeTerrain(await res.arrayBuffer()).chunks[0];
      reportMissing(own, new Error(`${res.status}: the world's ground instead`));
    }
    const file = await fetchTileFile('terrain', name);
    return file && decodeTerrain(file).chunks[0];
  }

  const fetchImageryBlob = (name: string) => fetchPhoto(name, map?.bundledTiles);

  /** Draws a tile with a photo, or in its corners' colours. */
  function paint(entry: Loaded, photo?: ImageryEntry) {
    const mesh = entry.mesh!, { pick } = entry;
    entry.imageryKey = photo ? tileName(photo.tile) : '';
    mesh.material = photo ? photoMaterial : material;
    mesh.useVertexColors = !photo;
    if (!photo) {
      photos.remove(mesh);
      plain.add(mesh, { pick, bind(effect) { slopeBack(mesh, WORLD_SLOPE); detailTile(mesh, effect); } });
      return;
    }
    // Its own part of a coarser tile's photo.
    const dz = entry.tile.z - photo.tile.z, scale = 1 / (1 << dz);
    const u = (entry.tile.x - (photo.tile.x << dz)) * scale, v = 1 - (entry.tile.y - (photo.tile.y << dz) + 1) * scale;
    const texture = photo.texture!;
    plain.remove(mesh);
    photos.add(mesh, { pick, bind(effect) { slopeBack(mesh, WORLD_SLOPE); detailTile(mesh, effect); effect.setTexture('diffuseSampler', texture); effect.setFloat3('photoAt', u, v, scale); } });
  }

  /** Binds the finest loaded imagery tile (exact or nearest ancestor with cropped UVs) onto a terrain tile mesh. */
  function applyImagery(entry: Loaded) {
    if (!entry.mesh || !entry.hasGeometry) return;
    let found: ImageryEntry | undefined;
    for (let t: TileKey = entry.tile; t.z >= WORLD_TILES.minZoom; t = parent(t)) {
      const candidate = imagery.get(tileName(t));
      if (candidate?.status === 'ok' && candidate.texture) {
        found = candidate;
        break;
      }
    }
    if (!found) {
      for (const cz of COARSE_ZOOMS) {
        const candidate = imagery.get(tileName(ancestorTile(entry.tile, cz)));
        if (candidate?.status === 'ok' && candidate.texture) {
          found = candidate;
          break;
        }
      }
    }
    if (entry.imageryKey !== (found ? tileName(found.tile) : '')) paint(entry, found);
  }

  /** The camera is far enough from a window's middle to centre it again. */
  const leaves = (w: { x: number; z: number; half: number }) => Math.max(Math.abs(eyeX - w.x), Math.abs(eyeZ - w.z)) > w.half * 0.4;

  /** The photos painted on the ground, the coarser first. */
  const paintable = () => [...imagery.values()].filter((e) => e.status === 'ok' && e.overlapsBase).sort((a, b) => a.tile.z - b.tile.z);

  /** A tile's rectangle in a square of ground, in shares of its sides; undefined: outside. */
  function placeIn({ half, next, canvas: { px } }: PaintedGround, tile: TileKey): [number, number, number, number] | undefined {
    const r = tileRect(map!.origin!, tile), edge = 0.5 / px; // over its neighbours' edges: no seams
    const u = (x: number) => (x - next.x + half) / (2 * half), v = (z: number) => (z - next.z + half) / (2 * half);
    const at: [number, number, number, number] = [u(r.x0) - edge, v(r.z0) - edge, u(r.x1) + edge, v(r.z1) + edge];
    return at[0] < 1 && at[1] < 1 && at[2] > 0 && at[3] > 0 ? at : undefined;
  }

  /** Hands over a photo's texture, made in a coming frame: ten photos come at once, and made then they held one for 20 to 50 ms. Rejected if it cannot be read. */
  async function withTexture(photo: Blob, isGone: () => boolean, use: (texture: Texture) => void) {
    const image = await readPhoto(photo);
    await new Promise<void>((resolve, reject) => builds.addQuick(image, () => {
      if (isGone()) image.close();
      else try { use(photoTexture(scene, image)); } catch (err) { reject(err as Error); }
      resolve();
    }));
  }

  /** The texture of a photo that is only painted, again. */
  function unpack(entry: ImageryEntry) {
    if (entry.unpacking) return;
    entry.unpacking = true;
    const name = tileName(entry.tile), isGone = () => imagery.get(name) !== entry;
    void withTexture(entry.file!, isGone, (texture) => {
      entry.unpacking = false;
      entry.texture = texture;
      if (windows.length) scheduleBaseFlush();
      if (sharp.length) builds.addQuick(sharp, paintSharp);
    }).catch(() => { if (!isGone()) dropImagery(name); });
  }

  /** Whether a photo is fine enough for a window, and no finer than it must be. */
  const suits = (w: PaintedGround, tile: TileKey) => windowTakes(w.zoom, tile, (name) => imagery.get(name)?.status);
  /** Whether a window there is now shows a tile's photo. */
  const inWindow = (tile: TileKey) => [...windows, ...sharp].some((w) => placeIn(w, tile) && suits(w, tile));
  /** Photos that are only painted leave the graphics card, but those in the windows: these are painted again as the camera goes. */
  function letGo() {
    for (const entry of imagery.values()) {
      if (!entry.file || !entry.texture || base?.fresh.includes(entry.tile)) continue;
      if (inWindow(entry.tile)) continue;
      entry.texture.dispose();
      entry.texture = undefined;
    }
  }

  /** Paints the photos on a square: all of them, or only where new ones came; false: not yet. */
  function paintGround(ground: PaintedGround, items: readonly ImageryEntry[], all: boolean) {
    const names = new Set(items.map((e) => tileName(e.tile)));
    const hidden = ({ z, x, y }: TileKey) => [0, 1].every((i) => [0, 1].every((j) => names.has(tileName({ z: z + 1, x: 2 * x + i, y: 2 * y + j }))));
    const photos: PlacedPhoto[] = [];
    let whole = true;
    for (const entry of items) {
      if (!(all || ground.fresh.some((f) => within(entry.tile, f)))) continue;
      const at = placeIn(ground, entry.tile);
      if (!at || hidden(entry.tile)) continue; // that last: it makes names, and few are in a window
      if (entry.texture) photos.push({ photo: entry.texture, at });
      else { unpack(entry); whole = false; }
    }
    if (!whole || ((all || photos.length) && !painter.paint(ground.canvas, photos, all))) return false;
    ({ x: ground.x, z: ground.z } = ground.next);
    ground.fresh = [];
    ground.ready = items.length > 0;
    return true;
  }

  /** Paints a square that goes with the camera, near it again if it left; false: not yet. */
  function paintWindow(ground: PaintedGround, items: readonly ImageryEntry[]) {
    const all = !ground.ready || leaves(ground), step = ground.half / 2;
    ground.next = all ? { x: Math.round(eyeX / step) * step, z: Math.round(eyeZ / step) * step } : { x: ground.x, z: ground.z };
    return paintGround(ground, items, all);
  }

  /** One window over the city a call. */
  function paintSharp() {
    if (!sharp.length) return;
    if (!sharpZones.some((c) => Math.hypot(eyeX - c.x, eyeZ - c.z) < c.radius + SHARP[0].half)) {
      for (const w of sharp) w.ready = false;
      return;
    }
    const next = sharp.find((w) => !w.ready || leaves(w) || (w.fresh.length && clock - w.painted > SHARP_EVERY));
    if (!next || !paintWindow(next, paintable().filter((e) => suits(next, e.tile)))) return;
    next.painted = clock;
    letGo();
  }

  function* flushBaseTexture(ground: PaintedGround) {
    if (base !== ground) return;
    let done = !base.fresh.length || paintGround(base, paintable().filter((e) => inBase(e.tile.z)), !base.ready);
    for (const w of windows) if (!w.ready || w.fresh.length || leaves(w)) {
      yield;
      if (base !== ground) return;
      done = paintWindow(w, paintable().filter((e) => suits(w, e.tile))) && done;
    }
    if (done) letGo();
    else scheduleBaseFlush();
  }

  function scheduleBaseFlush() {
    const ground = base;
    if (ground) baseFlushTimer ??= setTimeout(() => {
      baseFlushTimer = undefined;
      builds.addQuick(ground, () => flushBaseTexture(ground));
    }, 60);
  }

  /** The tiles to choose from, for the map and the graphics as they are now. */
  function treeOf({ origin, detailZones, detailPolygons, detailTiles }: FieldMap) {
    return origin && new TileTree(origin, choice, { zones: cities.length ? [...detailZones ?? [], ...cities] : detailZones, polygons: detailPolygons, tiles: detailTiles });
  }

  function insideLocal(r: ReturnType<typeof tileRect>) {
    return skip > 0 && r.x0 >= -skip && r.x1 <= skip && r.z0 >= -skip && r.z1 <= skip;
  }

  /** Fetches what is asked for, one at a time: each request is up to a millisecond of a headset's, and tens come at once. */
  function* asking() {
    for (let next = ask.shift(); next; next = ask.shift()) {
      const [t, loads] = next;
      const known = (loads === load ? loaded : imagery).get(t.name);
      if (known && !isDue(known, clock)) continue;
      loads(t);
      yield;
    }
  }

  /** Whether a coarser photo over it has come. */
  function hasCoarser(tile: TileKey) {
    for (let z = tile.z - 1; z >= WORLD_TILES.minZoom; z--) if (imagery.get(tileName(ancestorTile(tile, z)))?.arrived) return true;
    return false;
  }

  /** There is none, or its server did not answer: the windows that waited for it take the finer ones that are here (windowTakes). */
  function noPhoto(entry: ImageryEntry) {
    entry.status = 'missing';
    if (!entry.overlapsBase) return;
    for (const w of [...windows, ...sharp]) if (entry.tile.z === w.zoom && placeIn(w, entry.tile)) w.fresh.push(entry.tile);
    if (windows.some((w) => w.fresh.length)) scheduleBaseFlush();
  }

  function loadImagery(tile: TileKey) {
    const name = tileName(tile), forMap = map!;
    const r = tileRect(forMap.origin!, tile);
    const overlapsBase = tile.z >= WORLD_TILES.minZoom && skip > 0 && r.x1 >= -skip && r.x0 <= skip && r.z1 >= -skip && r.z0 <= skip;
    const entry: ImageryEntry = { tile, status: 'loading', overlapsBase, used: clock };
    imagery.set(name, entry);
    void fetchImageryBlob(name)
      .then(async (blob) => {
        if (!blob || map !== forMap || imagery.get(name) !== entry) {
          if (imagery.get(name) === entry) {
            noPhoto(entry);
            if (tile.z === WORLD_TILES.minZoom) requestCoarseImagery(tile);
          }
          return;
        }
        entry.arrived = true;
        // At once to the finer photos below it, unless those were asked for as a coarser one came: choosing tiles is a millisecond of a headset's.
        if (!hasCoarser(tile)) wait = 0;
        if (insideLocal(r) && !(base && inBase(tile.z)) && !inWindow(tile)) { // only painted, and not yet: as those let go of
          entry.file = blob;
          entry.status = 'ok';
          return;
        }
        try {
          await withTexture(blob, () => map !== forMap || imagery.get(name) !== entry, (texture) => {
            entry.texture = texture;
            if (insideLocal(r)) entry.file = blob; // no mesh shows it
            entry.status = 'ok';
            for (const terrainEntry of loaded.values()) {
              if (terrainEntry.mesh && terrainEntry.hasGeometry) applyImagery(terrainEntry);
            }
            if (!entry.overlapsBase) return;
            if (base && inBase(tile.z)) base.fresh.push(tile);
            for (const w of windows) if (suits(w, tile)) w.fresh.push(tile);
            if (base?.fresh.length || windows.length) scheduleBaseFlush();
            for (const w of sharp) {
              if (suits(w, tile) && r.x1 > w.x - w.half && r.x0 < w.x + w.half && r.z1 > w.z - w.half && r.z0 < w.z + w.half) w.fresh.push(tile);
            }
          });
        } catch {
          if (imagery.get(name) === entry) noPhoto(entry);
        }
      })
      .catch(() => {
        if (imagery.get(name) === entry) {
          noPhoto(entry);
          entry.again = later(clock);
          if (tile.z === WORLD_TILES.minZoom) requestCoarseImagery(tile);
        }
      });
  }

  function requestCoarseImagery(z9Tile: TileKey) {
    for (const cz of COARSE_ZOOMS) {
      const anc = ancestorTile(z9Tile, cz);
      if (!imagery.has(tileName(anc))) loadImagery(anc);
    }
  }

  /** Asks once more for the coarsest tiles whose server did not answer; update does for the others. */
  function askCoarseAgain() {
    for (const c of [...coarseTerrain.values()]) if (isDue(c, clock)) loadCoarseTerrain(c.tile);
    for (const img of [...imagery.values()]) if (img.tile.z < WORLD_TILES.minZoom && isDue(img, clock)) loadImagery(img.tile);
  }

  /** Synthesizes or upgrades a missing z9 terrain tile from its finest loaded coarse ancestor (z6 or z3). */
  function applyCoarseTerrain(entry: Loaded) {
    if (coarseFor(entry)) builds.addGround(entry, () => buildCoarse(entry));
  }

  /** The finest coarse tile there is for an entry without its own, if finer than what it shows. */
  function coarseFor(entry: Loaded) {
    if (!map || loaded.get(tileName(entry.tile)) !== entry || entry.status !== 'missing' || entry.tile.z !== WORLD_TILES.minZoom) return;
    let best: CoarseTerrainEntry | undefined;
    for (const cz of COARSE_ZOOMS) {
      const c = coarseTerrain.get(tileName(ancestorTile(entry.tile, cz)));
      if (c?.status === 'ok' && c.chunk) { best = c; break; }
    }
    return best?.chunk && !(entry.coarseZoom && entry.coarseZoom >= best.tile.z) ? { tile: best.tile, chunk: best.chunk } : undefined;
  }

  function* buildCoarse(entry: Loaded) {
    const best = coarseFor(entry), forMap = map;
    if (!best || !forMap) return;
    const rawChunk = sampleSubChunk(best.tile, best.chunk, entry.tile, 6);
    const built = yield* tileMesh(scene, material, forMap, entry.tile, rawChunk, skip, builds);
    if (map !== forMap || loaded.get(tileName(entry.tile)) !== entry) { built.mesh.dispose(); return; } // moved on meanwhile
    entry.coarseZoom = best.tile.z;
    stand(entry, built);
    applyCoarseTerrain(entry); // a finer one may have come meanwhile
  }

  /** Gives a tile its ground, in place of what stood in for it. */
  function stand(entry: Loaded, built: Pick<Loaded, 'chunk' | 'pick' | 'hasGeometry'> & { mesh: Mesh }) {
    const wasVisible = entry.mesh?.isEnabled(false) ?? false;
    if (entry.mesh) {
      show(entry, false);
      entry.mesh.dispose();
    }
    entry.chunk = built.chunk;
    entry.mesh = built.mesh;
    entry.pick = built.pick;
    entry.hasGeometry = built.hasGeometry;
    entry.mesh.setEnabled(false);
    applyImagery(entry);
    if (wasVisible) show(entry, true);
    wait = 0; // show it, and cut the finest tiles from it
  }

  function loadCoarseTerrain(anc: TileKey) {
    const name = tileName(anc), known = coarseTerrain.get(name);
    if (known && !isDue(known, clock)) return;
    const c: CoarseTerrainEntry = { tile: anc, status: 'loading' };
    coarseTerrain.set(name, c);
    fetchTerrainTile(name)
      .then((chunk) => {
        c.chunk = chunk;
        c.status = chunk ? 'ok' : 'missing';
        for (const entry of loaded.values()) applyCoarseTerrain(entry);
      })
      .catch(() => {
        c.status = 'missing';
        c.again = later(clock);
      });
  }

  function requestCoarseTerrain(entry: Loaded) {
    for (const cz of COARSE_ZOOMS) loadCoarseTerrain(ancestorTile(entry.tile, cz));
    applyCoarseTerrain(entry);
  }

  function load(tile: TileNode) {
    const { name } = tile, forMap = map!;
    // Asked for again, it keeps what stands in for it until its own is there.
    const entry: Loaded = loaded.get(name) ?? { tile, status: 'loading', used: clock, shown: 0 };
    entry.again = undefined;
    loaded.set(name, entry);
    // The top-down loader keeps the z15 ancestor resident. Each split halves the
    // sample count per side, so z19 has only 9 x 9 heights and never needs a fetch.
    const ancestor = ancestorTile(tile, Math.min(tile.z, MAX_TERRAIN_ZOOM));
    const parentChunk = loaded.get(tileName(ancestor))?.chunk;
    const chunk = tile.z <= MAX_TERRAIN_ZOOM
      ? fetchTerrainTile(name)
      : Promise.resolve().then(() => sampleSubChunk(ancestor, parentChunk!, tile, TILE_K - (tile.z - MAX_TERRAIN_ZOOM)));
    const missing = () => {
      entry.status = 'missing';
      if (tile.z === WORLD_TILES.minZoom) requestCoarseTerrain(entry);
    };
    chunk
      .then((rawChunk) => {
        const isGone = () => map !== forMap || loaded.get(name) !== entry; // moved on meanwhile
        if (isGone()) return;
        if (!rawChunk) { missing(); return; }
        entry.arrived = true;
        entry.land = rawChunk.heights.some((h) => Math.abs(h) > SEA_LEVEL);
        wait = 0; // immediately descend to finer child terrain tiles
        // Not under the entry's key: one that stands in for it may still wait there.
        builds.addGround(rawChunk, function* () {
          if (isGone()) return;
          const built = yield* tileMesh(scene, material, forMap, tile, rawChunk, skip, builds);
          if (isGone()) { built.mesh.dispose(); return; }
          entry.status = 'ok';
          stand(entry, built);
        });
      })
      .catch(() => {
        if (loaded.get(name) !== entry) return;
        entry.again = later(clock);
        missing();
      });
  }

  /** Shows a tile or not, to the eye and to the physics (FieldMap.world). */
  function show(entry: Loaded, on: boolean) {
    const visible = on && enabled;
    if (!entry.mesh || entry.mesh.isEnabled(false) === visible) return;
    entry.mesh.setEnabled(visible);
    if (visible) map?.world?.show(entry.tile, entry.chunk!);
    else map?.world?.hide(entry.tile);
  }

  function drop(name: string) {
    const entry = loaded.get(name);
    if (entry) {
      show(entry, false);
      entry.mesh?.dispose();
    }
    loaded.delete(name);
  }

  function dropImagery(name: string) {
    const entry = imagery.get(name);
    if (!entry) return;
    // Detach any terrain mesh still referencing this texture before disposing it.
    for (const terrainEntry of loaded.values()) {
      if (terrainEntry.imageryKey === name) {
        if (terrainEntry.mesh) paint(terrainEntry);
      }
    }
    entry.texture?.dispose();
    imagery.delete(name);
  }

  function disposeBase() {
    if (baseFlushTimer !== undefined) {
      clearTimeout(baseFlushTimer);
      baseFlushTimer = undefined;
    }
    for (const w of windows.splice(0)) w.canvas.dispose();
    for (const w of sharp.splice(0)) w.canvas.dispose();
    cities = sharpZones = [];
    base?.canvas.dispose();
    base = undefined;
    baseHandle = undefined;
  }

  return {
    /** The ground as it is shown in the box, to lay things on (onGround.ts). */
    groundIn({ x0, z0, x1, z1 }: TileRect): GroundPart[] {
      const parts: GroundPart[] = [];
      for (const { mesh, hasGeometry, tile: { rect: r } } of loaded.values()) {
        if (!mesh || !hasGeometry || !mesh.isEnabled(false) || r.x0 >= x1 || r.x1 <= x0 || r.z0 >= z1 || r.z1 <= z0) continue;
        parts.push({
          ...r, x: mesh.position.x, z: mesh.position.z, count: mesh.subMeshes[0].indexCount, // its coarser versions come after
          positions: mesh.getVerticesData(VertexBuffer.PositionKind)!, normals: mesh.getVerticesData(VertexBuffer.NormalKind)!, indices: mesh.getIndices()!,
        });
      }
      return parts;
    },
    /** Where the ground is water, for the map's own ground too. */
    water,
    get baseTexture(): WorldBaseTexture | undefined {
      return baseHandle;
    },
    get coversOrigin(): boolean {
      return coversOrigin;
    },
    /** The map whose surroundings to draw; none without a place on Earth (an invented map). */
    setMap(next: FieldMap | undefined, scenery: SceneryDetail, season: Season) {
      water.setMap(next, season);
      choice = scenery === 'ultra' ? { ...WORLD_TILES, split: WORLD_TILES.split * ULTRA_SPLIT } : WORLD_TILES;
      if (next === map) {
        tiles = map && treeOf(map);
        return;
      }
      for (const name of [...loaded.keys()]) drop(name);
      for (const name of [...imagery.keys()]) dropImagery(name);
      for (const [name, c] of [...coarseTerrain.entries()]) {
        if (c.status === 'missing') coarseTerrain.delete(name);
      }
      disposeBase();
      setCoversOrigin(false);
      map = next?.origin ? next : undefined;
      skip = map?.terrain ? terrainReach(map.terrain) : 0;
      if (map?.origin && skip > 0) {
        base = paintedGround('worldBase', BASE_PX, skip);
        const reach = skip;
        if (!map.imagery?.length && (map.bundledTiles?.size || map.detailPolygons?.length || map.detailTiles?.length
          || map.detailZones?.some(zone => zone.maxZoom >= MAX_TERRAIN_ZOOM))) {
          for (const { half, zoom } of WINDOWS) windows.push(paintedGround('localTiles', windowPx, half, zoom));
        }
        // The windows are only for the map's own ground: beyond it each tile has its photo on its own mesh.
        if (map.imagery?.length) cities = cityZones(map.origin, CITY_REACH, skip);
        sharpZones = cities.filter((c) => c.maxZoom > MAX_TERRAIN_ZOOM && isWithin(c.x, c.z, skip));
        if (sharpZones.length) {
          for (const { half, zoom, px } of SHARP) {
            sharp.push({ ...paintedGround('cityGround', px[scenery === 'low' || scenery === 'medium' ? 0 : 1], half, zoom), painted: 0 });
          }
        }
        const ground = base;
        baseHandle = { texture: base.texture, reach, windows, sharp, active: () => enabled && ground.ready };
      }
      tiles = map && treeOf(map);
      photosOf = new WeakMap();
      toShow.length = ask.length = 0;
      wait = 0;
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      wait = 0;
      if (!on) {
        for (const entry of loaded.values()) show(entry, false);
        setCoversOrigin(false);
      }
    },
    /** Each frame: the camera at x, z (map frame), height m above the map's origin. */
    update(dt: number, x: number, z: number, height: number) {
      if (!map || !enabled) return;
      clock += dt;
      if ((wait -= dt) > 0) return;
      wait = EVERY;
      water.update(clock - asked, x, z);
      asked = clock;
      eyeX = x;
      eyeZ = z;
      if (windows.some((w) => w.ready && leaves(w))) scheduleBaseFlush();
      if (sharp.length) builds.addQuick(sharp, paintSharp);
      // Twice a second, for hundreds of tiles: what was there the last time is not made anew (tileTree.ts).
      const wanted = tiles!.around(x, z, Math.max(0, height));
      // Each wanted tile, or the nearest loaded parent standing in for it.
      chosen++;
      toShow.length = 0;
      ask.length = 0;
      for (const tile of wanted) {
        // Walk top-down from minZoom (z9) -> tile.z so unbaked regions stop at the coarse parent
        // instead of firing dozens of 404s for z10..z13 children. Where one level's file has come, all
        // those below are asked for at once: one level after the other took seconds of the loading screen.
        const { chain } = tile, localOnly = skip > 0 && insideLocal(tile.rect);
        let baked = false, coarser = localOnly;
        for (const t of chain) {
          if (localOnly && insideLocal(t.rect)) break;
          const entry = loaded.get(t.name);
          if (entry) entry.used = clock;
          if (!entry || isDue(entry, clock)) ask.push([t, load]);
          if (entry?.status === 'missing') { coarser = true; break; }
          baked ||= !!entry?.arrived;
          // Tiles past the finest heights are cut from the built chunk of their ancestor there (load).
          if (!baked || (t.z >= MAX_TERRAIN_ZOOM && entry?.status !== 'ok')) break;
        }
        baked = false;
        let photos = photosOf.get(tile);
        if (!photos) photosOf.set(tile, photos = photoChain(chain, map.bundledTiles));
        for (const t of photos) {
          // Under the sea's water a coarser photo will do: a tile that is all sea asks for no fine one, and none is asked for before that is known.
          if (!coarser && t.z > WORLD_TILES.maxZoom && !loaded.get(t.name)?.land) break;
          const img = imagery.get(t.name);
          if (img) img.used = clock;
          if (!img || isDue(img, clock)) ask.push([t, loadImagery]);
          if (img?.status === 'missing') {
            if (map.bundledTiles?.has(`tiles/imagery/${tile.name}.jpg`)) continue;
            break;
          }
          baked ||= !!img?.arrived;
          if (!baked) break;
        }
        if (localOnly) continue;
        for (let i = chain.length - 1; i >= 0; i--) {
          const entry = loaded.get(chain[i].name);
          if (!entry) continue;
          entry.used = clock;
          if (entry.mesh) {
            if (entry.shown !== chosen) toShow.push(entry);
            entry.shown = chosen;
            break;
          }
        }
      }
      askCoarseAgain();
      // The coarser first: they stand in for the rest. Of a level the nearest first. Several wanted tiles share a parent: once each.
      if (ask.length) {
        const away = ({ rect: r }: TileNode) => Math.hypot((r.x0 + r.x1) / 2 - x, (r.z0 + r.z1) / 2 - z);
        ask.sort(([a], [b]) => a.z - b.z || away(a) - away(b));
        builds.addQuick(ask, asking);
      }
      // A parent standing in hides its children, so the two never overlap.
      for (const entry of toShow) {
        const { chain } = entry.tile;
        for (let i = chain.length - 2; i >= 0; i--) {
          if (loaded.get(chain[i].name)?.shown !== chosen) continue;
          entry.shown = 0;
          break;
        }
      }
      for (const entry of loaded.values()) show(entry, entry.shown === chosen);
      if (skip === 0) {
        let covered = false;
        for (const { shown, tile: { rect: r } } of toShow) if (shown === chosen && r.x0 <= 0 && r.x1 >= 0 && r.z0 <= 0 && r.z1 >= 0) covered = true;
        setCoversOrigin(covered);
      }
      if (loaded.size > KEEP) {
        const old = [...loaded.entries()].filter(([, e]) => e.used !== clock).sort((a, b) => a[1].used - b[1].used);
        for (const [name] of old.slice(0, loaded.size - KEEP)) drop(name);
      }
      if (imagery.size > KEEP_IMAGERY) {
        // Missing world tiles have no image memory. Keep their negative entries
        // separately so probing empty regions cannot evict a real photograph.
        let missing = 0;
        for (const e of imagery.values()) if (e.status === 'missing') missing++;
        const excess = imagery.size - missing - KEEP_IMAGERY;
        if (missing > KEEP_IMAGERY) {
          const stale = [...imagery.entries()].filter(([, e]) => e.status === 'missing' && e.used !== clock).sort((a, b) => a[1].used - b[1].used);
          for (const [name] of stale.slice(0, missing - KEEP_IMAGERY)) dropImagery(name);
        }
        if (excess <= 0) return;
        const inUse = new Set<string>();
        for (const { shown, imageryKey } of toShow) if (shown === chosen && imageryKey) inUse.add(imageryKey);
        const old = [...imagery.entries()]
          .filter(([name, e]) => e.status === 'ok' && e.used !== clock && !inUse.has(name) && (!e.overlapsBase || e.tile.z > WORLD_TILES.maxZoom) && e.tile.z >= WORLD_TILES.minZoom)
          .sort((a, b) => a[1].used - b[1].used);
        for (const [name] of old.slice(0, excess)) dropImagery(name);
      }
    },
    dispose() {
      for (const name of [...loaded.keys()]) drop(name);
      for (const name of [...imagery.keys()]) dropImagery(name);
      for (const [name, c] of [...coarseTerrain.entries()]) {
        if (c.status === 'missing') coarseTerrain.delete(name);
      }
      disposeBase();
      painter.dispose();
      plain.dispose();
      photos.dispose();
      material.dispose();
      photoMaterial.dispose(false, true);
      water.dispose();
    },
  };
}
