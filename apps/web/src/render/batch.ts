// Many still meshes of one material drawn as one. Babylon does all its work for every mesh each
// frame: looks through it, sorts it, asks whether its material is ready and binds that anew, fifteen
// calls to the GPU before the one that draws. Over a city that was most of a phone's script. Here
// the material is bound once, by a mesh that stands for all, and each then costs its place and its draw.
//
// The meshes themselves stay as they were (shadows are cast from them, they are shown and hidden by
// setEnabled), only no camera looks through them any more (field.ts).
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Effect } from '@babylonjs/core/Materials/effect';
import { Material } from '@babylonjs/core/Materials/material';
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { choosesItself, shadowNear } from './aircraftShade';
import { seenRun } from './awayWalls';

const batched = new WeakSet<AbstractMesh>();
/** Whether a batch draws it, so that no camera needs to look through it. */
export const isBatched = (mesh: AbstractMesh) => batched.has(mesh);

/** What a camera sees of a host's meshes, the nearest first. */
interface Seen { meshes: Mesh[]; away: number[]; length: number }

/** Draws those of the batch's meshes that show the aircraft's shadow, or those that do not. */
class Host extends Mesh {
  private readonly seen = new Map<Camera | null, Seen>();
  private effect: Effect | null = null;
  private readonly all: ReadonlySet<Mesh>;
  /** Which of them it draws now. */
  takes: (mesh: Mesh) => boolean = () => true;

  constructor(name: string, scene: Scene, like: Mesh, all: ReadonlySet<Mesh>, receiveShadows: boolean) {
    super(name, scene);
    this.all = all;
    like.geometry!.applyToMesh(this); // for its kinds of data only: what the shader is made for
    this.material = like.material;
    this.isPickable = false;
    this.receiveShadows = receiveShadows;
    this.freezeWorldMatrix();
    choosesItself.add(this);
  }

  override getClassName() { return 'BatchHost'; }

  /** Asked by whatever is about to draw for a camera: here it picks the meshes. */
  override isInFrustum(planes: Plane[]): boolean {
    const camera = this.getScene().activeCamera, eye = camera?.globalPosition;
    let seen = this.seen.get(camera);
    if (!seen) this.seen.set(camera, seen = { meshes: [], away: [], length: 0 });
    const { meshes, away } = seen;
    let n = 0;
    for (const mesh of this.all) {
      if (!mesh.isEnabled(false) || !mesh.isVisible || !mesh.isInFrustum(planes) || !this.takes(mesh)) continue;
      const { centerWorld: c } = mesh.getBoundingInfo().boundingSphere;
      const far = eye ? (c.x - eye.x) ** 2 + (c.y - eye.y) ** 2 + (c.z - eye.z) ** 2 : 0;
      let i = n++;
      for (; i > 0 && away[i - 1] > far; i--) { meshes[i] = meshes[i - 1]; away[i] = away[i - 1]; }
      meshes[i] = mesh;
      away[i] = far;
    }
    meshes.length = away.length = seen.length = n; // none kept that are gone
    return n > 0;
  }

  /** @internal Babylon's: before the material is bound. Each mesh binds its own data as it is drawn. */
  override _bind(_subMesh: SubMesh, effect: Effect) {
    this.effect = effect;
    return this;
  }

  /** @internal Babylon's: with all bound. */
  override _draw(subMesh: SubMesh, fillMode: number) {
    const { effect } = this, scene = this.getScene(), engine = scene.getEngine(), camera = scene.activeCamera, seen = this.seen.get(camera);
    if (!effect || !seen) return this;
    const eye = camera?.globalPosition;
    let drawn = 0;
    for (let i = 0; i < seen.length; i++) {
      const mesh = seen.meshes[i], [sub] = mesh.subMeshes;
      run.start = sub.indexStart;
      run.count = sub.indexCount;
      if (eye) seenRun(mesh, eye.x, eye.z, run);
      effect.setMatrix('world', mesh.getWorldMatrix());
      if (fillMode === Material.TriangleFillMode) {
        mesh.geometry!._bind(effect);
        engine.drawElementsType(fillMode, run.start, run.count);
      } else { // the lines of all of it (the debug view)
        mesh._bind(sub, effect, fillMode, false);
        mesh._draw(sub, fillMode);
      }
      drawn += run.count;
    }
    subMesh.indexCount = drawn; // for the counts of triangles only
    return this;
  }
}
const run = { start: 0, count: 0 };

export type Batch = ReturnType<typeof createBatch>;
export function createBatch(name: string, scene: Scene) {
  const all = new Set<Mesh>();
  let plain: Host | undefined, shaded: Host | undefined;
  /** Whether the shader without the aircraft's shadow is made: till then all are drawn with it. */
  let made = false, asked = -1;
  const ready = () => {
    if (made || asked === scene.getFrameId()) return made;
    asked = scene.getFrameId();
    return made = plain!.isReady(true) && !plain!.subMeshes[0].materialDefines?.isDirty;
  };
  return {
    /** A mesh that stands still, its matrix frozen: with the same material and kinds of data as the others. Leaves as it is disposed of. */
    add(mesh: Mesh) {
      if (!shaded) {
        shaded = new Host(`${name} shaded`, scene, mesh, all, true);
        plain = new Host(name, scene, mesh, all, false);
        shaded.takes = (m) => !ready() || shadowNear(scene, m);
        plain.takes = (m) => made && !shadowNear(scene, m);
      }
      all.add(mesh);
      batched.add(mesh);
      mesh.onDisposeObservable.addOnce(() => { all.delete(mesh); });
    },
    dispose() {
      plain?.dispose(false, false);
      shaded?.dispose(false, false);
      plain = shaded = undefined;
    },
  };
}
