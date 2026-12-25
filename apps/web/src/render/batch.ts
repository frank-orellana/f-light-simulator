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
import type { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import type { Geometry } from '@babylonjs/core/Meshes/geometry';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { isPooled } from './pool';
import { choosesItself, redraw, shadowNear } from './aircraftShade';

const batched = new WeakSet<AbstractMesh>();
/** Whether a batch draws it, so that no camera needs to look through it. */
export const isBatched = (mesh: AbstractMesh) => batched.has(mesh);

/** What there is to a mesh of a batch besides its place. */
export interface Hooks {
  /** Puts in `out` which of its indices to draw for this camera; else all its first part's. */
  pick?(camera: Camera, out: { start: number; count: number }): void;
  /** What of the shader's is its own, set just before it is drawn. */
  bind?(effect: Effect): void;
}

const late = new WeakSet<AbstractMesh>();
/** Whether it is better drawn after the rest: ground, most of which something hides. */
export const isDrawnLate = (mesh: AbstractMesh) => late.has(mesh);

/** What a camera sees of a host's meshes, the nearest first. */
interface Seen { meshes: Mesh[]; away: number[]; length: number }

/** What to draw of the buffers some of them share; mesh: any of those. */
interface Runs { mesh: Mesh; starts: Int32Array; counts: Int32Array; length: number }

/** Draws those of the batch's meshes that show the aircraft's shadow, or those that do not. */
class Host extends Mesh {
  private readonly seen = new Map<Camera | null, Seen>();
  private effect: Effect | null = null;
  private readonly runs = new Map<Geometry, Runs>();
  private multi: WEBGL_multi_draw | null | undefined;
  private readonly all: ReadonlyMap<Mesh, Hooks>;
  /** Which of them it draws now. */
  takes: (mesh: Mesh, planes: readonly Plane[]) => boolean = () => true;

  constructor(name: string, scene: Scene, like: Mesh, all: ReadonlyMap<Mesh, Hooks>, receiveShadows: boolean) {
    super(name, scene);
    this.all = all;
    like.geometry!.applyToMesh(this); // for its kinds of data only: what the shader is made for
    this.material = like.material;
    this.useVertexColors = like.useVertexColors;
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
    for (const mesh of this.all.keys()) {
      if (!mesh.isEnabled(false) || !mesh.isVisible || !mesh.isInFrustum(planes) || !this.takes(mesh, planes)) continue;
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
    let drawn = 0;
    for (let i = 0; i < seen.length; i++) {
      const mesh = seen.meshes[i], [sub] = mesh.subMeshes, hooks = this.all.get(mesh), { geometry } = mesh;
      run.start = sub.indexStart;
      run.count = sub.indexCount;
      if (camera) hooks?.pick?.(camera, run);
      hooks?.bind?.(effect);
      if (geometry && fillMode === Material.TriangleFillMode && isPooled(geometry)) {
        let runs = this.runs.get(geometry);
        if (!runs) this.runs.set(geometry, runs = { mesh, starts: new Int32Array(64), counts: new Int32Array(64), length: 0 });
        if (runs.length === runs.starts.length) {
          for (const k of ['starts', 'counts'] as const) { const more = new Int32Array(2 * runs.length); more.set(runs[k]); runs[k] = more; }
        }
        runs.mesh = mesh;
        runs.starts[runs.length] = run.start;
        runs.counts[runs.length++] = run.count;
        drawn += run.count;
        continue;
      }
      effect.setMatrix('world', mesh.getWorldMatrix());
      if (fillMode === Material.TriangleFillMode) {
        geometry!._bind(effect);
        engine.drawElementsType(fillMode, run.start, run.count);
      } else { // the lines of all of it (the debug view)
        mesh._bind(sub, effect, fillMode, false);
        mesh._draw(sub, fillMode);
      }
      drawn += run.count;
    }
    for (const [geometry, runs] of this.runs) {
      if (geometry.isDisposed()) this.runs.delete(geometry);
      else if (runs.length) this.drawRuns(effect, geometry, runs);
    }
    subMesh.indexCount = drawn; // for the counts of triangles only
    return this;
  }

  /** Meshes that share their buffers and place (pool.ts), in one call where the browser has it. */
  private drawRuns(effect: Effect, geometry: Geometry, runs: Runs) {
    const engine = this.getScene().getEngine() as ThinEngine, { starts, counts, length } = runs;
    runs.length = 0;
    effect.setMatrix('world', runs.mesh.getWorldMatrix());
    geometry._bind(effect);
    this.multi ??= engine._gl.getExtension('WEBGL_multi_draw');
    if (!this.multi) {
      for (let i = 0; i < length; i++) engine.drawElementsType(Material.TriangleFillMode, starts[i], counts[i]);
      return;
    }
    const { is32Bits } = geometry.getIndexBuffer()!, gl = engine._gl;
    for (let i = 0; i < length; i++) starts[i] *= is32Bits ? 4 : 2; // in bytes
    engine.applyStates();
    engine._reportDrawCall();
    this.multi.multiDrawElementsWEBGL(gl.TRIANGLES, counts, 0, is32Bits ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, starts, 0, length);
  }
}
const run = { start: 0, count: 0 };

export type Batch = ReturnType<typeof createBatch>;
/** shadow: whether the aircraft's may fall on them; last: they are better drawn after the rest. */
export function createBatch(name: string, scene: Scene, { shadow = true, last = false } = {}) {
  const all = new Map<Mesh, Hooks>();
  let plain: Host | undefined, shaded: Host | undefined;
  /** Whether the shader without the aircraft's shadow is made: till then all are drawn with it. */
  let made = false, asked = -1;
  const ready = () => {
    if (made || asked === scene.getFrameId()) return made;
    asked = scene.getFrameId();
    redraw(plain!); // a frozen material says it is ready without looking whether its shader is
    return made = plain!.isReady(true) && !plain!.subMeshes[0].materialDefines?.isDirty;
  };
  const start = (like: Mesh) => {
    plain = new Host(name, scene, like, all, false);
    if (last) late.add(plain);
    if (!shadow) return;
    shaded = new Host(`${name} shaded`, scene, like, all, true);
    if (last) late.add(shaded);
    shaded.takes = (m, planes) => !ready() || shadowNear(scene, m, planes);
    plain.takes = (m, planes) => made && !shadowNear(scene, m, planes);
  };
  return {
    /** A mesh that stands still, its matrix frozen: with the same material and kinds of data as the others. Leaves as it is disposed of. */
    add(mesh: Mesh, hooks: Hooks = {}) {
      if (!plain) start(mesh);
      if (!all.has(mesh)) mesh.onDisposeObservable.addOnce(() => { all.delete(mesh); });
      all.set(mesh, hooks);
      batched.add(mesh);
    },
    /** Out of this one, to be added to another. */
    remove(mesh: Mesh) { all.delete(mesh); },
    dispose() {
      plain?.dispose(false, false);
      shaded?.dispose(false, false);
      plain = shaded = undefined;
    },
  };
}
