// The shaders of a scene that is not drawn yet, made while the player looks at the menu: a part of its meshes asked at a time.
// Drawing it hidden for that, and asking every mesh each frame, took up to 100 ms a frame from the menu's aircraft.
import type { Effect } from '@babylonjs/core/Materials/effect';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';

/** Whether a shader that was asked for is not there yet. One whose material waits for its picture is not asked for before that is in. */
function isMaking(scene: Scene) {
  const { _compiledEffects: all } = scene.getEngine() as unknown as { _compiledEffects: Record<string, Effect> };
  return Object.values(all).some((effect) => !effect.isReady());
}

/** Goes on with it for so many ms: whether all can be drawn, or there is more to ask, or all was asked and is being made, or only files on their way are missing. more: something is still to come, so it is not asked of the whole yet. */
export function createShadersAhead(scene: Scene): (ms: number, more: boolean) => 'ready' | 'asking' | 'waits' | 'files' {
  /** Asked once each: a city has thousands, and they answer slowly. */
  let ready = new WeakSet<AbstractMesh>(), at = 0, waits = false;
  return (ms, more) => {
    const until = performance.now() + ms, { meshes } = scene;
    while (at < meshes.length) {
      const mesh = meshes[at++];
      if (!mesh.subMeshes?.length || ready.has(mesh)) continue;
      if (mesh.isReady(true)) ready.add(mesh);
      else waits = true;
      if (performance.now() >= until) return 'asking';
    }
    const all = !waits && !more && !scene.getWaitingItemsCount(); // with a file on its way the scene says no, after a long look at every mesh
    at = 0;
    waits = false;
    if (!all) return isMaking(scene) ? 'waits' : 'files';
    if (scene.isReady()) return 'ready'; // its textures and passes too, and what was changed since it was asked; a long question, so last
    ready = new WeakSet();
    return 'waits';
  };
}
