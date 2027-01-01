// Piers and docks over the water, streamed on the shared z14 grid (core worldPiers.ts, baked on demand by geodata).
// Decks of wood or concrete, on piles where they stand high: a mesh a cell of a tile, all of one material and drawn
// as a batch. What is drawn is what one can land on and fly into (WorldGround.setSolids).
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap, type Structure } from '@f-light/core/map';
import type { SceneryDetail } from '@f-light/core/settings';
import { terrainReach } from '@f-light/core/terrain';
import { tileName, tileRect, type TileKey } from '@f-light/core/worldTiles';
import { decodeWorldPiers, pierBoxes, WORLD_PIERS_VERSION, WORLD_PIER_ZOOM, worldPierTilesAround, type WorldPier } from '@f-light/core/worldPiers';
import { createBatch } from './batch';
import { Footing, type BuildQueue } from './buildQueue';
import { receiveShade } from './sceneryShade';
import { standInFor } from './standIns';
import { fetchTileFile, groundUnder, isDue, later, type Asked } from './worldFiles';

/** Seconds between looking which tiles are wanted; tiles kept; built again where the ground moved more than this, m. */
const EVERY = 0.5, KEEP = 40, MOVED = 0.05;
/** How far piers are drawn, m. */
const REACH: Record<SceneryDetail, number> = { low: 1000, medium: 1600, high: 2600, ultra: 3500 };
/** Cells of a tile each way, and how near one's piles are drawn, m. */
const CELLS = 4, PILES = 500;
/** Piles: how far apart along a deck, half their thickness, and how far in from its edge and under the water, m. */
const APART = 9, HALF = 0.2, IN = 0.4, DEEP = 1.5;
/** A deck this wide is of concrete, m. */
const CONCRETE = 14;
const WOOD = [[0.46, 0.4, 0.33], [0.52, 0.47, 0.4], [0.4, 0.36, 0.31]], STONE = [[0.56, 0.55, 0.53], [0.5, 0.5, 0.49]], PILE = [0.27, 0.23, 0.19];

interface Cell { mesh: Mesh; x: number; z: number; around: number; decks: number; all: number }
interface TileEntry extends Asked { tile: TileKey; status: 'loading' | 'ready' | 'missing'; piers: WorldPier[]; boxes: Structure[]; cells: Cell[]; footing?: Footing; used: number }

/** The triangles of some decks, their piles last; round a middle, so that the numbers stay small. */
export class Decks {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];
  private readonly cx: number;
  private readonly cz: number;
  constructor(cx: number, cz: number) {
    this.cx = cx;
    this.cz = cz;
  }
  get count() { return this.indices.length; }

  /** A box's sides and, where asked for, its top and underside. x, z: its middle; halves along its own axes. */
  box(x: number, z: number, heading: number, w: number, l: number, low: number, top: number, colour: readonly number[], lids: { top?: boolean; under?: boolean }) {
    const sin = Math.sin(heading), cos = Math.cos(heading);
    const at = (across: number, along: number): [number, number] => [x + along * sin + across * cos - this.cx, z + along * cos - across * sin - this.cz];
    const corners = [at(-w, -l), at(w, -l), at(w, l), at(-w, l)];
    corners.forEach(([ax, az], i) => {
      const [bx, bz] = corners[(i + 1) % 4], long = Math.hypot(bx - ax, bz - az) || 1;
      this.face([[ax, low, az], [ax, top, az], [bx, top, bz], [bx, low, bz]], [(bz - az) / long, 0, (ax - bx) / long], colour);
    });
    if (lids.top) this.face(corners.map(([a, b]) => [a, top, b]).reverse(), [0, 1, 0], colour);
    if (lids.under) this.face(corners.map(([a, b]) => [a, low, b]), [0, -1, 0], colour);
  }

  /** A flat face of four corners, in turn, seen from the side that its normal points to. */
  face(corners: readonly (readonly number[])[], normal: readonly number[], colour: readonly number[]) {
    const at = this.positions.length / 3;
    for (const c of corners) {
      this.positions.push(...c);
      this.normals.push(...normal);
      this.colors.push(...colour, 1);
    }
    // Turned to face its way, as Babylon has it.
    const [a, b, c] = corners, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const facing = (u[1] * v[2] - u[2] * v[1]) * normal[0] + (u[2] * v[0] - u[0] * v[2]) * normal[1] + (u[0] * v[1] - u[1] * v[0]) * normal[2];
    this.indices.push(...(facing < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => at + i));
  }

  mesh(name: string, scene: Scene): Mesh {
    const mesh = new Mesh(name, scene), data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.colors = this.colors;
    data.indices = this.indices;
    data.applyToMesh(mesh);
    mesh.position.set(this.cx, 0, this.cz);
    return mesh;
  }
}

/** Its own colour, the same wherever the tile stands. */
const colourOf = ({ u, v, width }: WorldPier) => {
  const list = width >= CONCRETE ? STONE : WOOD;
  return list[Math.floor(u * 65535 + v * 7919) % list.length];
};

function isOver({ x, z, width, length, heading = 0 }: Structure, atX: number, atZ: number): boolean {
  const sin = Math.sin(heading), cos = Math.cos(heading), dx = atX - x, dz = atZ - z;
  return Math.abs(dx * sin + dz * cos) <= length / 2 && Math.abs(dx * cos - dz * sin) <= width / 2;
}

export function createWorldPiers(scene: Scene, builds: BuildQueue) {
  const material = new StandardMaterial('worldPiers', scene);
  material.diffuseColor = Color3.White();
  material.specularColor = Color3.Black();
  receiveShade(material, false);
  // Behind what is painted on a deck (a helipad), before the ground's.
  material.zOffset = 2.5;
  material.zOffsetUnits = 36;
  material.freeze();
  for (const shadows of [true, false]) standInFor(scene, material, { colours: true, shadows });
  const batch = createBatch('worldPiers', scene);
  const loaded = new Map<string, TileEntry>();
  let map: FieldMap | undefined, terrainSkip = 0, scenery: SceneryDetail = 'high', enabled = true, wait = 0, clock = 0, eyeX = 0, eyeZ = 0, version = 0;

  const solids = (tile: TileKey) => `piers/${tileName(tile)}`;

  function clear(entry: TileEntry) {
    for (const { mesh } of entry.cells) mesh.dispose(false, false); // the material is shared
    entry.cells = [];
    if (entry.boxes.length) version++;
    entry.boxes = [];
    entry.footing = undefined;
    map?.world?.setSolids(solids(entry.tile), []);
  }

  function show(entry: TileEntry, on: boolean) {
    for (const { mesh, x, z, around, decks, all } of entry.cells) {
      const away = Math.hypot(x - eyeX, z - eyeZ) - around;
      mesh.subMeshes[0].indexCount = away < PILES ? all : decks;
      mesh.setEnabled(on && away < REACH[scenery]);
    }
  }

  function build(entry: TileEntry) {
    if (!map?.origin || !groundUnder(map, terrainSkip, entry.tile)) return;
    clear(entry);
    const forMap = map, r = tileRect(map.origin, entry.tile), footing = new Footing(map.world?.chunksIn(r) ?? [], (x, z) => heightAt(forMap, x, z));
    entry.footing = footing;
    const boxes = pierBoxes(entry.piers, r, footing.heightAt, (y) => !!forMap.world?.isSea(y));
    map.world?.setSolids(solids(entry.tile), boxes);
    entry.boxes = boxes;
    version++;
    const cells = new Map<number, number[]>(), cell = (share: number) => Math.min(CELLS - 1, Math.floor(share * CELLS));
    entry.piers.forEach(({ u, v }, i) => {
      const at = cell(v) * CELLS + cell(u), list = cells.get(at);
      if (list) list.push(i); else cells.set(at, [i]);
    });
    for (const [at, list] of cells) {
      const decks = new Decks((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
      for (const i of list) {
        const b = boxes[i];
        decks.box(b.x, b.z, b.heading!, b.width / 2, b.length / 2, b.bottom!, b.top, colourOf(entry.piers[i]), { top: true, under: entry.piers[i].kind === 'pier' });
      }
      const count = decks.count;
      for (const i of list) if (entry.piers[i].kind === 'pier') piles(decks, boxes[i]);
      const all = decks.count, mesh = decks.mesh(`worldPiers@${tileName(entry.tile)}/${at}`, scene);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.freezeWorldMatrix();
      batch.add(mesh);
      const { centerWorld: { x, z }, extendSizeWorld: half } = mesh.getBoundingInfo().boundingBox;
      entry.cells.push({ mesh, x, z, around: Math.hypot(half.x, half.z), decks: count, all });
    }
    show(entry, enabled);
  }

  function piles(decks: Decks, { x, z, width, length, heading = 0, bottom = 0, ground = 0 }: Structure) {
    const sin = Math.sin(heading), cos = Math.cos(heading), rows = Math.max(2, Math.round(length / APART) + 1);
    for (let i = 0; i < rows; i++) {
      const along = (i / (rows - 1) - 0.5) * (length - 2 * IN);
      for (const side of [-1, 1]) {
        const across = side * Math.max(0, width / 2 - IN);
        decks.box(x + along * sin + across * cos, z + along * cos - across * sin, heading, HALF, HALF, ground - DEEP, bottom, PILE, {});
      }
    }
  }

  const outdated = (entry: TileEntry) => entry.status === 'ready' && !!map
    && (!entry.footing || entry.footing.isLeft(map.world?.chunksIn(tileRect(map.origin!, entry.tile)) ?? [], (x, z) => heightAt(map!, x, z), MOVED));

  function queueBuild(entry: TileEntry) {
    if (outdated(entry)) builds.add(entry, () => { if (loaded.get(tileName(entry.tile)) === entry && outdated(entry)) build(entry); });
  }

  function load(tile: TileKey) {
    const name = tileName(tile), entry: TileEntry = { tile, status: 'loading', piers: [], boxes: [], cells: [], used: clock };
    loaded.set(name, entry);
    void fetchTileFile('piers', name, WORLD_PIERS_VERSION).catch(() => { entry.again = later(clock); return undefined; }).then((file) => {
      if (loaded.get(name) !== entry) return;
      entry.piers = file ? decodeWorldPiers(file) : [];
      entry.status = entry.piers.length ? 'ready' : 'missing';
      queueBuild(entry);
    }).catch(() => { entry.status = 'missing'; }); // a places server not started again since has none
  }

  function drop(name: string) {
    const entry = loaded.get(name);
    if (entry) clear(entry);
    loaded.delete(name);
  }

  return {
    /** Another number whenever there are other decks (deckAt). */
    get version() { return version; },
    /** The highest deck over a place. */
    deckAt(x: number, z: number): Structure | undefined {
      let top: Structure | undefined;
      for (const { boxes } of loaded.values()) for (const b of boxes) {
        if ((!top || b.top > top.top) && isOver(b, x, z)) top = b;
      }
      return top;
    },
    setMap(next: FieldMap | undefined, nextScenery: SceneryDetail) {
      scenery = nextScenery;
      wait = 0;
      if (next === map) return;
      for (const name of [...loaded.keys()]) drop(name);
      map = next?.origin ? next : undefined;
      terrainSkip = map?.terrain ? terrainReach(map.terrain) : 0;
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      for (const entry of loaded.values()) show(entry, on);
    },
    update(dt: number, x: number, z: number) {
      if (!map || !enabled) return;
      clock += dt;
      if ((wait -= dt) > 0) return;
      wait = EVERY;
      eyeX = x;
      eyeZ = z;
      for (const tile of worldPierTilesAround(map.origin!, x, z, REACH[scenery], WORLD_PIER_ZOOM)) {
        const entry = loaded.get(tileName(tile));
        if (entry && !isDue(entry, clock)) {
          entry.used = clock;
          queueBuild(entry);
        } else if (groundUnder(map, terrainSkip, tile)) load(tile);
      }
      for (const entry of loaded.values()) show(entry, true);
      if (loaded.size <= KEEP) return;
      const oldest = [...loaded].filter(([, e]) => e.used < clock).sort(([, a], [, b]) => a.used - b.used);
      for (const [name] of oldest.slice(0, loaded.size - KEEP)) drop(name);
    },
    dispose() {
      for (const name of [...loaded.keys()]) drop(name);
      batch.dispose();
      material.dispose();
    },
  };
}
