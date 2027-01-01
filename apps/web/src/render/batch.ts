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
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { RenderingGroup } from '@babylonjs/core/Rendering/renderingGroup';
import type { Scene } from '@babylonjs/core/scene';
import { drawRuns, isPooled } from './pool';
import { choosesItself, leaveAircraftOut, redraw, shadowNear } from './aircraftShade';

const batched = new WeakSet<AbstractMesh>();
let times = 0;
/** Another number whenever a mesh was given to a batch: it is then left out of what the cameras look through (field.ts). */
export const timesBatched = () => times;
/** Whether no camera needs to look through it, as a batch draws it. */
export const isBatched = (mesh: AbstractMesh) => batched.has(mesh);
/** The same for one that a batch of another kind draws (treeBatch.ts), or only the shadow maps (worldTrees.ts): Babylon looks at each hidden mesh too, each frame. */
export const setBatched = (mesh: AbstractMesh) => { batched.add(mesh); times++; };

/** What there is to a mesh of a batch besides its place. */
export interface Hooks {
  /** Puts in `out` which of its indices to draw for this camera, or of another mesh's; else all its first part's. None: a count of 0. */
  pick?(camera: Camera, out: { start: number; count: number; mesh: Mesh }): void;
  /** What of the shader's is its own, set just before it is drawn. */
  bind?(effect: Effect): void;
}

const late = new WeakSet<AbstractMesh>();
/** Whether it is better drawn after the rest: ground, most of which something hides. */
export const isDrawnLate = (mesh: AbstractMesh) => late.has(mesh);
/** Farther than anything: what is cut out is drawn from near to far (scene.ts), so these come after it. */
const fartherThan = (far: number) => new BoundingInfo(new Vector3(0, -far, 0), new Vector3(0, -far, 0));
const farthest = fartherThan(1e9), last = fartherThan(2e9);
/** Draws a mesh after the rest; veryLast: after the others of these too, whichever was made first. */
export const drawnLate = (host: Mesh, veryLast = false) => {
  late.add(host);
  for (const part of host.subMeshes) part.getBoundingInfo = () => (veryLast ? last : farthest);
};
// Babylon draws all that is solid before anything cut out. Among the trees the ground was then worked out
// over the whole screen, and the trees put over nearly all of it: it goes at the end of what is cut out.
const { dispatch } = RenderingGroup.prototype;
RenderingGroup.prototype.dispatch = function (subMesh, mesh = subMesh.getMesh(), material) {
  const { _opaqueSubMeshes: solid, _alphaTestSubMeshes: cutOut } = this as unknown as Record<string, { length: number; push(part: SubMesh): void }>;
  const { length } = solid;
  dispatch.call(this, subMesh, mesh, material);
  if (solid.length === length || !late.has(mesh)) return;
  solid.length = length;
  cutOut.push(subMesh);
};

/** What a camera sees of a host's meshes, the nearest first. */
interface Seen { meshes: Mesh[]; away: number[]; length: number }
const noted = (seen: Seen, mesh: Mesh, far: number) => {
  const { meshes, away } = seen;
  let i = seen.length++;
  for (; i > 0 && away[i - 1] > far; i--) { meshes[i] = meshes[i - 1]; away[i] = away[i - 1]; }
  meshes[i] = mesh;
  away[i] = far;
};

/**
 * A batch's meshes, with the box around each side by side: a camera is held against all of them each
 * frame, over a city a thousand, and one by one, for each host anew, that was a sixth of a phone's script.
 */
class Members {
  readonly hooks = new Map<Mesh, Hooks>();
  private readonly list: Mesh[] = [];
  private readonly places = new Map<Mesh, number>();
  /** Of each: its middle, and how far it reaches from there along x, y and z. */
  private boxes = new Float64Array(6 * 64);

  set(mesh: Mesh, hooks: Hooks) {
    this.hooks.set(mesh, hooks);
    let i = this.places.get(mesh);
    if (i === undefined) {
      this.places.set(mesh, i = this.list.length);
      this.list.push(mesh);
      if (6 * this.list.length > this.boxes.length) { const more = new Float64Array(2 * this.boxes.length); more.set(this.boxes); this.boxes = more; }
    }
    const { centerWorld: c, extendSizeWorld: e } = mesh.getBoundingInfo().boundingBox;
    this.boxes.set([c.x, c.y, c.z, e.x, e.y, e.z], 6 * i);
  }

  delete(mesh: Mesh) {
    this.hooks.delete(mesh);
    const i = this.places.get(mesh);
    if (i === undefined) return;
    this.places.delete(mesh);
    const last = this.list.pop()!, { length } = this.list;
    if (last === mesh) return;
    this.list[i] = last; // in its place
    this.places.set(last, i);
    this.boxes.copyWithin(6 * i, 6 * length, 6 * length + 6);
  }

  /** Has `each` told of those shown that these planes have in them, and how far they are from the eye, squared. */
  look(planes: readonly Plane[], eye: { x: number; y: number; z: number } | undefined, each: (mesh: Mesh, far: number) => void) {
    const { list, boxes: b } = this;
    next: for (let i = 0, o = 0; i < list.length; i++, o += 6) {
      const x = b[o], y = b[o + 1], z = b[o + 2];
      for (let p = 0; p < planes.length; p++) {
        const { normal: n, d } = planes[p];
        if (n.x * x + n.y * y + n.z * z + d < -(Math.abs(n.x) * b[o + 3] + Math.abs(n.y) * b[o + 4] + Math.abs(n.z) * b[o + 5])) continue next;
      }
      const mesh = list[i];
      if (mesh.isEnabled(false) && mesh.isVisible) each(mesh, eye ? (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2 : 0);
    }
  }
}

/** What to draw of the buffers some of them share; mesh: any of those. */
interface Runs { mesh: Mesh; starts: Int32Array; counts: Int32Array; length: number }

/** Draws those of the batch's meshes that show the aircraft's shadow, or those that do not. */
class Host extends Mesh {
  private readonly seen = new Map<Camera | null, Seen>();
  private effect: Effect | null = null;
  private readonly runs = new Map<Geometry, Runs>();
  private readonly all: Members;
  /** The one that draws the rest of them, if any. */
  other: Host | undefined;
  /** Whether what it is to draw for the camera has been picked by the other, and not asked for yet. */
  private picked: Camera | null | undefined;
  /** Which of them it draws now, the other the rest. */
  takes: (mesh: Mesh, planes: readonly Plane[]) => boolean = () => true;

  constructor(name: string, scene: Scene, like: Mesh, all: Members, receiveShadows: boolean) {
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
    const camera = this.getScene().activeCamera, seen = this.seenBy(camera), { other } = this;
    if (this.picked === camera) this.picked = undefined;
    else {
      seen.length = 0;
      const rest = other?.seenBy(camera);
      if (rest) rest.length = 0;
      this.all.look(planes, camera?.globalPosition, (mesh, far) => {
        if (this.takes(mesh, planes)) noted(seen, mesh, far);
        else if (rest) noted(rest, mesh, far);
      });
      seen.meshes.length = seen.away.length = seen.length; // none kept that are gone
      if (rest) {
        rest.meshes.length = rest.away.length = rest.length;
        other!.picked = camera;
      }
    }
    return seen.length > 0;
  }

  private seenBy(camera: Camera | null): Seen {
    let seen = this.seen.get(camera);
    if (!seen) this.seen.set(camera, seen = { meshes: [], away: [], length: 0 });
    return seen;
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
      const own = seen.meshes[i], [sub] = own.subMeshes, hooks = this.all.hooks.get(own);
      run.mesh = own;
      run.start = sub.indexStart;
      run.count = sub.indexCount;
      if (camera) hooks?.pick?.(camera, run);
      if (!run.count) continue;
      const { mesh } = run, { geometry } = mesh;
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
      else if (runs.length) this.drawShared(effect, geometry, runs);
    }
    subMesh.indexCount = drawn; // for the counts of triangles only
    return this;
  }

  /** Meshes that share their buffers and place (pool.ts), in one call where the browser has it. */
  private drawShared(effect: Effect, geometry: Geometry, runs: Runs) {
    const engine = this.getScene().getEngine() as ThinEngine, { starts, counts, length } = runs;
    runs.length = 0;
    effect.setMatrix('world', runs.mesh.getWorldMatrix());
    geometry._bind(effect);
    drawRuns(engine, geometry, starts, counts, length);
  }
}
const run = { start: 0, count: 0 } as { start: number; count: number; mesh: Mesh };

/** shadow: whether the aircraft's may fall on them; last: they are better drawn after the rest; alphaIndex: their turn among what is seen through. */
export function createBatch(name: string, scene: Scene, { shadow = true, last = false, alphaIndex = Number.MAX_VALUE } = {}) {
  const all = new Members();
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
    const host = (shows: boolean) => {
      const made = new Host(shows ? `${name} shaded` : name, scene, like, all, shows);
      made.alphaIndex = alphaIndex;
      if (last) drawnLate(made);
      return made;
    };
    // Those with the aircraft's shadow first: Babylon draws what is equally far in the order it was made. They are few, and hide
    // much of the rest, which drawn before them was worked out for nothing: 3 ms of 42 over the Grand Canyon.
    if (shadow) shaded = host(true);
    plain = host(false);
    if (!shaded) return;
    leaveAircraftOut(plain);
    shaded.takes = (m, planes) => !ready() || shadowNear(scene, m, planes);
    plain.takes = (m, planes) => !shaded!.takes(m, planes);
    shaded.other = plain;
    plain.other = shaded;
  };
  return {
    /** A mesh that stands still, its matrix frozen: with the same material and kinds of data as the others. Leaves as it is disposed of. */
    add(mesh: Mesh, hooks: Hooks = {}) {
      if (!plain) start(mesh);
      if (!all.hooks.has(mesh)) mesh.onDisposeObservable.addOnce(() => { all.delete(mesh); });
      all.set(mesh, hooks);
      setBatched(mesh);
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
