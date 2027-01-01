// Which meshes Babylon looks through for a camera each frame. It works out where every one of them is, and the box
// round it, before it asks whether the camera sees its layer: in the views from outside, the forty dials, needles and
// levers of a cockpit cost a tenth to a fifth of the script's frame, for nothing on the screen.
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import { isBatched, timesBatched } from './batch';
import { COCKPIT_LAYER, DEFAULT_LAYERS } from './cameras';

/** As Babylon takes them (Scene.getActiveMeshCandidates). */
export interface MeshList { data: AbstractMesh[]; length: number }

/** Whether it is in any of the lists once they are made: what a batch draws is not, but for one on a layer of its own. */
const isListed = (mesh: AbstractMesh) => !isBatched(mesh) || !(mesh.layerMask & DEFAULT_LAYERS);

/**
 * Whether the lists are out of date for meshes that came, went or were given to a batch: making them goes through every
 * mesh of the scene, and as scenery streams in nearly all that comes and goes is drawn by a batch.
 */
export function watchMeshes(scene: Scene, lists: ReturnType<typeof createMeshLists>) {
  /** Those since the last time asked: a new mesh is given to its batch only after it has come. */
  const came = new Set<AbstractMesh>();
  let went = false, times = timesBatched();
  const added = scene.onNewMeshAddedObservable.add((mesh) => { came.add(mesh); });
  const removed = scene.onMeshRemovedObservable.add((mesh) => { if (!came.delete(mesh) && isListed(mesh)) went = true; });
  return {
    /** Since the last time asked. */
    changed() {
      let changed = went;
      if (came.size) {
        for (const mesh of came) changed ||= isListed(mesh);
        came.clear();
      }
      if (times !== timesBatched()) {
        times = timesBatched();
        changed ||= lists.of(null).data.some(isBatched);
      }
      went = false;
      return changed;
    },
    dispose() {
      added.remove();
      removed.remove();
    },
  };
}

export function createMeshLists() {
  const all: MeshList = { data: [], length: 0 }, outside: MeshList = { data: [], length: 0 }, special: MeshList = { data: [], length: 0 };
  const fill = (list: MeshList, data: AbstractMesh[]) => { list.data = data; list.length = data.length; };
  return {
    /** meshes: those a camera may see; every: all there are. Each mesh's layer is set by then: again when one comes or goes. */
    fill(meshes: AbstractMesh[], every: readonly AbstractMesh[]) {
      fill(all, meshes);
      // Few are on layers of their own, and thousands may be looked through as one comes.
      const own: AbstractMesh[] = [], cockpit = new Set<AbstractMesh>();
      for (const m of every) {
        const layers = m.layerMask;
        if (!(layers & DEFAULT_LAYERS)) own.push(m);
        if (layers === COCKPIT_LAYER) cockpit.add(m);
      }
      // Only what is the cockpit's alone: what is seen from outside alone casts the aircraft's shadow in the cockpit view too,
      // and the shadow's map is fitted to where those parts are.
      fill(outside, cockpit.size ? meshes.filter((m) => !cockpit.has(m)) : meshes);
      // For a camera that sees none of the scenery's layers (the one that draws the radio, which
      // sees that alone): only the meshes on layers of their own.
      fill(special, own);
    },
    /** What to look through for this camera: the same list each time, not to be changed. */
    of(camera: Camera | null): MeshList {
      if (!camera) return all;
      if (!(camera.layerMask & DEFAULT_LAYERS)) return special;
      return camera.layerMask & COCKPIT_LAYER ? all : outside;
    },
  };
}
