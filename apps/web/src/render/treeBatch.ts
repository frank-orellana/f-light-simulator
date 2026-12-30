// The trees' tiles (tiles.ts) drawn a kind of picture at a time. Each tile is a mesh, and Babylon does
// all its work for every one: sorts it, asks whether its material is ready, binds that anew. In the woods
// that was a third of the script on a phone. Here the material is bound once, by a mesh that stands for
// all the tiles of one material and shape, and each then costs its buffers and its draw. As batch.ts, for instances.
//
// The tiles stay as they were, shown and hidden by setEnabled and isVisible; no camera looks through them
// any more (field.ts).
import { Constants } from '@babylonjs/core/Engines/constants';
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Effect } from '@babylonjs/core/Materials/effect';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import { Matrix, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { setBatched } from './batch';
import { drawnBetween } from './distanceFade';
import { shared } from './tiles';
import { createTreeOrder } from './treeOrder';

/** Cameras that leave out tiles they could see: the radio's (radioScreen.ts). */
const skips = new WeakMap<Camera, (mesh: AbstractMesh, eye: Vector3) => boolean>();
export const skipTiles = (camera: Camera, skip: (mesh: AbstractMesh, eye: Vector3) => boolean) => { skips.set(camera, skip); };

/**
 * m that a tile may be out of its material's range (distanceFade.ts) and still be drawn: a headset's eyes stand
 * beside the camera asked for, and a picture may lean out of its tree's box.
 */
const SLACK = 10;

/** reach: past how far off its middle it is not drawn, m, squared. */
interface Tile { mesh: Mesh; reach: number }
/** The tiles a camera sees, the nearest first. */
interface Seen { tiles: Mesh[]; away: number[]; length: number }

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
export function drawCopies(mesh: Mesh, effect: Effect, engine: ThinEngine, fillMode: number) {
  const count = mesh.thinInstanceCount, part = mesh.subMeshes[0];
  if (fillMode === Constants.MATERIAL_TriangleFillMode) {
    mesh.geometry!._bind(effect);
    engine.drawElementsType(fillMode, part.indexStart, part.indexCount, count);
  } else { // the lines of all of it (the debug view)
    mesh._bind(part, effect, fillMode);
    mesh._draw(part, fillMode, count);
  }
  return part.indexCount * count;
}

class TreeHost extends Mesh {
  /** All it has, and those worth asking each frame (look): a map has thousands, most out of reach. */
  private all: Tile[] = [];
  private shown: Tile[] = [];
  private readonly seen = new Map<Camera | null, Seen>();
  private readonly order: ReturnType<typeof createTreeOrder>;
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
  }

  override getClassName() { return 'TreeHost'; }

  put(mesh: Mesh) {
    const tile = { mesh, reach: (mesh.getLODLevels()[0]?.distanceOrScreenCoverage ?? Infinity) ** 2 };
    // By the box around it too, not only the ball, as field.ts has it for what cameras do look through.
    mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_STANDARD;
    this.all.push(tile);
    this.shown.push(tile);
    mesh.onDisposeObservable.addOnce(() => {
      this.all = this.all.filter((t) => t !== tile);
      this.shown = this.shown.filter((t) => t !== tile);
    });
  }
  look() { this.shown = this.all.filter(({ mesh }) => mesh.isEnabled(false)); }

  /** By its box: a tile is far larger than the band it is drawn in, and the shader would drop its trees one by one. */
  private isOutOfRange(tile: Mesh, eye: Vector3) {
    const { minimumWorld: min, maximumWorld: max } = tile.getBoundingInfo().boundingBox;
    const x0 = min.x - eye.x, x1 = eye.x - max.x, y0 = min.y - eye.y, y1 = eye.y - max.y, z0 = min.z - eye.z, z1 = eye.z - max.z;
    const nearest = Math.max(x0, x1, 0) ** 2 + Math.max(y0, y1, 0) ** 2 + Math.max(z0, z1, 0) ** 2;
    return nearest > this.far || Math.min(x0, x1) ** 2 + Math.min(y0, y1) ** 2 + Math.min(z0, z1) ** 2 < this.near;
  }

  /** Asked by whatever is about to draw for a camera: here it picks the tiles. */
  override isInFrustum(planes: Plane[]): boolean {
    const camera = this.getScene().activeCamera, eye = camera?.globalPosition, skip = camera && skips.get(camera);
    let seen = this.seen.get(camera);
    if (!seen) this.seen.set(camera, seen = { tiles: [], away: [], length: 0 });
    const { tiles, away } = seen;
    let n = 0;
    for (const { mesh: tile, reach } of this.shown) {
      if (!tile.isEnabled(false) || !tile.isVisible) continue;
      const { centerWorld: c } = tile.getBoundingInfo().boundingSphere;
      const far = eye ? (c.x - eye.x) ** 2 + (c.y - eye.y) ** 2 + (c.z - eye.z) ** 2 : 0;
      if (far > reach || eye && this.isOutOfRange(tile, eye) || !tile.isInFrustum(planes) || eye && skip?.(tile, eye)) continue;
      if (eye && !skip) this.order.sees(tile, eye);
      let i = n++;
      for (; i > 0 && away[i - 1] > far; i--) { tiles[i] = tiles[i - 1]; away[i] = away[i - 1]; }
      tiles[i] = tile;
      away[i] = far;
    }
    tiles.length = away.length = seen.length = n; // none kept that are gone
    if (!n) return false;
    // Sorted among the rest by its nearest tile, or where its trees begin if that is farther: near trees hide far ones.
    const { centerWorld } = this.getBoundingInfo().boundingSphere;
    centerWorld.copyFrom(tiles[0].getBoundingInfo().boundingSphere.centerWorld);
    if (eye && away[0] > 0 && away[0] < this.near) centerWorld.subtractInPlace(eye).scaleInPlace(Math.sqrt(this.near / away[0])).addInPlace(eye);
    return true;
  }

  /** @internal Babylon's: with the material bound. */
  override _renderWithThinInstances(_: SubMesh, fillMode: number, effect: Effect, engine: ThinEngine) {
    const scene = this.getScene(), seen = this.seen.get(scene.activeCamera);
    if (!seen) return;
    let placed: Matrix = this.getWorldMatrix(), corners = 0;
    for (let i = 0; i < seen.length; i++) {
      const tile = seen.tiles[i], world = tile.getWorldMatrix();
      // The map's own tiles are all placed from its origin, the world's each from its middle.
      if (!sameWorld(world, placed)) effect.setMatrix('world', placed = world);
      const { onBeforeDrawObservable: asked } = tile;
      if (asked.hasObservers()) asked.notifyObservers(tile); // treeStats.ts
      corners += drawCopies(tile, effect, engine, fillMode);
    }
    scene._activeIndices.addCount(corners, false);
    engine.unbindInstanceAttributes();
  }
}

const sameWorld = (a: Matrix, b: Matrix) => a === b || a.isIdentity() && b.isIdentity();

export function createTreeBatches(scene: Scene) {
  /** By the material and the shape. */
  const hosts = new Map<string, TreeHost>(), order = createTreeOrder(scene);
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
    /** Not the tiles, nor the materials. */
    dispose() {
      order.dispose();
      for (const host of hosts.values()) host.dispose(false, false);
      hosts.clear();
    },
  };
}
