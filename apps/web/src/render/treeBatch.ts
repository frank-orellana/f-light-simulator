// The trees' tiles (tiles.ts) drawn a kind of picture at a time. Each tile is a mesh, and Babylon does
// all its work for every one: sorts it, asks whether its material is ready, binds that anew. In the woods
// that was a third of the script on a phone. Here the material is bound once, by a mesh that stands for
// all the tiles of one material and shape, and each then costs its buffers and its draw. As batch.ts, for instances.
//
// The tiles stay as they were, shown and hidden by setEnabled and isVisible; no camera looks through them
// any more (field.ts).
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Effect } from '@babylonjs/core/Materials/effect';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import { Matrix, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Node } from '@babylonjs/core/node';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { setBatched } from './batch';
import { drawnBetween } from './distanceFade';
import { shared } from './tiles';
import { cellDistance, cellsOf, drawFrom, isBoxInFrustum, type Box, type TreeCell } from './treeCells';
import { createTreeGather, type Gathered, type GatherTile } from './treeGather';
import { createTreeOrder, REACH } from './treeOrder';

/** Cameras that leave out tiles they could see: the radio's (radioScreen.ts). */
const skips = new WeakMap<Camera, (mesh: AbstractMesh, eye: Vector3) => boolean>();
export const skipTiles = (camera: Camera, skip: (mesh: AbstractMesh, eye: Vector3) => boolean) => { skips.set(camera, skip); };
/** Whether this camera leaves it out: for tiles that another batch draws (field.ts). */
export const isSkipped = (camera: Camera, mesh: AbstractMesh) => !!skips.get(camera)?.(mesh, camera.globalPosition);

/**
 * m that a tile may be out of its material's range (distanceFade.ts) and still be drawn: a headset's eyes stand
 * beside the camera asked for, and a picture may lean out of its tree's box.
 */
const SLACK = 10;

/** reach: past how far off its middle, x, y, z, it is not drawn, m, squared. With the box around it, which stands still: asked for in the mesh each frame, it cost several times the rest. */
type Tile = GatherTile;
/** Trees of a tile that are drawn together: all of it, or cells of it after one another, from the first on. plain: all of them past REACH, where
 * corners cost more than the empty pixels that a closer outline saves (docs/PERFORMANCE.md, "Far trees of a city"). */
interface Run { tile: Mesh; cell: TreeCell | undefined; count: number; away: number; plain: boolean }
/** What a camera sees, the nearest first: the first so many of the runs, the others for another frame. */
interface Seen { runs: Run[]; length: number }

/** How far the nearest of a box is, m, squared. */
const nearest = (c: Box, { x, y, z }: Vector3) => Math.max(c.x0 - x, x - c.x1, 0) ** 2 + Math.max(c.y0 - y, y - c.y1, 0) ** 2 + Math.max(c.z0 - z, z - c.z1, 0) ** 2;

/** Puts one more in its place among those seen. */
function insert(seen: Seen, tile: Mesh, cell: TreeCell | undefined, count: number, away: number, plain: boolean): Run {
  const { runs } = seen, run = runs[seen.length] ?? { tile, cell, count, away, plain };
  run.tile = tile;
  run.cell = cell;
  run.count = count;
  run.away = away;
  run.plain = plain;
  let i = seen.length++;
  for (; i > 0 && runs[i - 1].away > away; i--) runs[i] = runs[i - 1];
  return runs[i] = run;
}

/** Makes host, a mesh of its own, bind the material for meshes of copies as this one is, and draws nothing of its own. */
export function standFor(host: Mesh, like: Mesh) {
  shared(like.geometry!, host.name).applyToMesh(host);
  host.material = like.material;
  host.sideOrientation = like.sideOrientation;
  host.hasVertexAlpha = like.hasVertexAlpha;
  host.alphaIndex = like.alphaIndex;
  host.isPickable = false;
  host.receiveShadows = false;
  // One tree, never drawn: what the shader is made for, and Babylon's way to _renderWithThinInstances.
  host.thinInstanceSetBuffer('matrix', new Float32Array(Matrix.Identity().asArray()), 16, true);
  host.thinInstanceSetBuffer('tint', new Float32Array(4), 4, true);
  host.freezeWorldMatrix();
}

/** Draws a mesh's copies with the material of the host that stands for it bound: how many corners. */
export const drawCopies = (mesh: Mesh, effect: Effect, engine: ThinEngine, fillMode: number) => drawFrom(mesh, undefined, mesh.thinInstanceCount, effect, engine, fillMode);

class TreeHost extends Mesh {
  /** All it has, and those worth asking each frame (look): a map has thousands, most out of reach. */
  private all: Tile[] = [];
  private shown: Tile[] = [];
  private readonly seen = new Map<Camera | null, Seen>();
  private readonly order: ReturnType<typeof createTreeOrder>;
  /** What each camera sees, tree by tree (treeGather.ts): a headset's cameras and those that skip tiles have none, they draw the tiles. */
  private readonly gathers = new Map<Node, ReturnType<typeof createTreeGather>>();
  private readonly gathered = new Map<Node, readonly Gathered[]>();
  /** A tile all nearer than near or farther than far has no pixel to show, m, squared. */
  private readonly near: number;
  private readonly far: number;

  constructor(name: string, scene: Scene, like: Mesh, order: ReturnType<typeof createTreeOrder>) {
    super(name, scene);
    this.order = order;
    const { near, far } = drawnBetween(like.material);
    this.near = Math.max(0, near - SLACK) ** 2;
    this.far = (far + SLACK) ** 2;
    standFor(this, like);
    this.subMeshes[0].indexCount = like.subMeshes[0].indexCount; // less the plainer shape behind it, as its tiles
  }

  override getClassName() { return 'TreeHost'; }

  put(mesh: Mesh) {
    const { minimumWorld: min, maximumWorld: max, centerWorld: middle } = mesh.getBoundingInfo().boundingBox;
    const tile: Tile = {
      mesh, reach: (mesh.getLODLevels()[0]?.distanceOrScreenCoverage ?? Infinity) ** 2, x: middle.x, y: middle.y, z: middle.z,
      x0: min.x, y0: min.y, z0: min.z, x1: max.x, y1: max.y, z1: max.z,
    };
    this.all.push(tile);
    this.shown.push(tile);
    mesh.onDisposeObservable.addOnce(() => {
      this.all = this.all.filter((t) => t !== tile);
      this.shown = this.shown.filter((t) => t !== tile);
    });
  }
  look() { this.shown = this.all.filter(({ mesh }) => mesh.isEnabled(false)); }

  /** By its box: a tile is far larger than the band it is drawn in, and the shader would drop its trees one by one. */
  private isOutOfRange(c: Box, eye: Vector3) {
    const { x, y, z } = eye;
    const x0 = c.x0 - x, x1 = x - c.x1, y0 = c.y0 - y, y1 = y - c.y1, z0 = c.z0 - z, z1 = z - c.z1;
    return nearest(c, eye) > this.far
      || Math.min(x0, x1) ** 2 + Math.min(y0, y1) ** 2 + Math.min(z0, z1) ** 2 < this.near;
  }

  private readonly letGo = (camera: Node) => {
    this.gathers.get(camera)?.dispose();
    this.gathers.delete(camera);
    this.gathered.delete(camera);
    camera.onDisposeObservable.removeCallback(this.letGo); // it outlives a map, and would keep this one's trees
  };
  /** The trees a camera sees, if it is one they are gathered for and there are not too many. */
  private gather(camera: Camera, planes: Plane[]) {
    if (skips.has(camera) || camera.isRigCamera || camera.rigCameras.length) return undefined;
    let gather = this.gathers.get(camera);
    if (!gather) {
      this.gathers.set(camera, gather = createTreeGather(this.name, this, Math.sqrt(this.near), Math.sqrt(this.far), REACH));
      camera.onDisposeObservable.add(this.letGo);
    }
    return gather.of(this.shown, camera.globalPosition, planes, this.getScene().getFrameId());
  }

  /** Asked by whatever is about to draw for a camera: here it picks the trees, or the tiles and their cells. */
  override isInFrustum(planes: Plane[]): boolean {
    const camera = this.getScene().activeCamera, eye = camera?.globalPosition, skip = camera && skips.get(camera);
    const gathered = camera && this.gather(camera, planes);
    if (gathered) {
      this.gathered.set(camera, gathered);
      const first = gathered.find(({ count }) => count);
      if (first) this.getBoundingInfo().boundingSphere.centerWorld.set(first.matrices[12], first.matrices[13], first.matrices[14]); // sorted among the rest by its nearest tree
      return !!first;
    }
    if (camera) this.gathered.delete(camera);
    let seen = this.seen.get(camera);
    if (!seen) this.seen.set(camera, seen = { runs: [], length: 0 });
    const was = seen.length;
    seen.length = 0;
    for (const box of this.shown) {
      const { mesh: tile } = box, far = eye ? (box.x - eye.x) ** 2 + (box.y - eye.y) ** 2 + (box.z - eye.z) ** 2 : 0;
      if (far > box.reach || eye && this.isOutOfRange(box, eye) || !isBoxInFrustum(box, planes) || !tile.isEnabled(false) || !tile.isVisible || eye && skip?.(tile, eye)) continue;
      const cells = eye && cellsOf(tile);
      if (!cells) {
        if (eye && !skip) this.order.sees(tile, eye);
        insert(seen, tile, undefined, tile.thinInstanceCount, far, !!eye && nearest(box, eye) > REACH ** 2);
        continue;
      }
      // Far ones after one another in one draw; near ones each on its own, as near trees hide far ones.
      let last: Run | undefined;
      for (const cell of cells) {
        if (this.isOutOfRange(cell, eye) || !isBoxInFrustum(cell, planes)) { last = undefined; continue; }
        const level = cellDistance(cell, eye.x, eye.z);
        if (!skip) this.order.sees(cell, eye, level);
        if (last && level >= REACH) { last.count += cell.count; continue; }
        const run = insert(seen, tile, cell, cell.count, ((cell.x0 + cell.x1) / 2 - eye.x) ** 2 + ((cell.y0 + cell.y1) / 2 - eye.y) ** 2 + ((cell.z0 + cell.z1) / 2 - eye.z) ** 2, level >= REACH);
        last = level >= REACH ? run : undefined;
      }
    }
    const { runs, length } = seen;
    for (let i = length; i < was; i++) runs[i].tile = runs[i].cell = undefined!; // none kept that are gone
    if (!length) return false;
    // Sorted among the rest by its nearest trees, or where they begin if that is farther: near trees hide far ones.
    const { centerWorld } = this.getBoundingInfo().boundingSphere, { tile, cell, away } = runs[0];
    if (cell) centerWorld.set((cell.x0 + cell.x1) / 2, (cell.y0 + cell.y1) / 2, (cell.z0 + cell.z1) / 2);
    else centerWorld.copyFrom(tile.getBoundingInfo().boundingSphere.centerWorld);
    if (eye && away > 0 && away < this.near) centerWorld.subtractInPlace(eye).scaleInPlace(Math.sqrt(this.near / away)).addInPlace(eye);
    return true;
  }

  override dispose(...how: Parameters<Mesh['dispose']>) {
    for (const camera of [...this.gathers.keys()]) this.letGo(camera);
    super.dispose(...how);
  }

  /** @internal Babylon's: with the material bound. */
  override _renderWithThinInstances(_: SubMesh, fillMode: number, effect: Effect, engine: ThinEngine) {
    const scene = this.getScene(), camera = scene.activeCamera, gathered = camera && this.gathered.get(camera), seen = this.seen.get(camera);
    let placed: Matrix = this.getWorldMatrix(), corners = 0;
    if (gathered) {
      for (const { mesh, count, plain } of gathered) {
        if (!count) continue;
        if (mesh.onBeforeDrawObservable.hasObservers()) mesh.onBeforeDrawObservable.notifyObservers(mesh); // treeStats.ts
        corners += drawFrom(mesh, undefined, count, effect, engine, fillMode, plain);
      }
      scene._activeIndices.addCount(corners, false);
      engine.unbindInstanceAttributes();
      return;
    }
    if (!seen) return;
    for (let i = 0; i < seen.length; i++) {
      const { tile, cell, count, plain } = seen.runs[i], world = tile.getWorldMatrix();
      // The map's own tiles are all placed from its origin, the world's each from its middle.
      if (!sameWorld(world, placed)) effect.setMatrix('world', placed = world);
      const { onBeforeDrawObservable: asked } = tile;
      if (asked.hasObservers()) asked.notifyObservers(tile); // treeStats.ts
      corners += drawFrom(tile, cell, count, effect, engine, fillMode, plain);
    }
    scene._activeIndices.addCount(corners, false);
    engine.unbindInstanceAttributes();
  }
}

const sameWorld = (a: Matrix, b: Matrix) => a === b || a.isIdentity() && b.isIdentity();

export function createTreeBatches(scene: Scene) {
  /** By the material and the shape. */
  const hosts = new Map<string, TreeHost>(), order = createTreeOrder(scene);
  function clear() {
    for (const host of hosts.values()) host.dispose(false, false);
    hosts.clear();
  }
  return {
    /** A tile of copies of the mesh called shape, its matrix frozen and its trees in it. Leaves as it is disposed of. */
    add(tile: Mesh, shape: string) {
      const key = `${tile.material!.uniqueId}/${shape}`;
      let host = hosts.get(key);
      if (!host) hosts.set(key, host = new TreeHost(`${shape} batch`, scene, tile, order));
      host.put(tile);
      setBatched(tile);
    },
    /** Tiles were shown or hidden: only those shown now are asked after until the next time. Never called, all are. */
    look() { for (const host of hosts.values()) host.look(); },
    /** Not the tiles, nor the materials. Others may be added after. */
    clear,
    /** As clear, for good: nothing would put the trees of tiles added after in order, nor let go of those tiles. */
    dispose() {
      order.dispose();
      clear();
    },
  };
}
