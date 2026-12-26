// Ground has coarser versions of itself in its mesh, for when it is so far away that nobody can tell.
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { FarVersion } from '@f-light/core/terrainMesh';
import type { Hooks } from './batch';

/** A version is drawn only where it is off by less than this many pixels of the screen, at the camera's zoom. */
const FAR_PIXELS = 0.8;

/** Picks the first version that will do, the coarsest first; none: the mesh's own part. The mesh has its place already. */
export function pickFar(mesh: Mesh, versions: readonly FarVersion[]): Hooks['pick'] {
  const engine = mesh.getScene().getEngine();
  const { minimumWorld: low, maximumWorld: high } = mesh.getBoundingInfo().boundingBox;
  return (camera, out) => {
    const { x, y, z } = camera.globalPosition;
    const away = Math.hypot(Math.max(0, low.x - x, x - high.x), Math.max(0, low.y - y, y - high.y), Math.max(0, low.z - z, z - high.z));
    const pixels = engine.getRenderHeight() / (2 * Math.tan(camera.fov / 2));
    for (const { error, start, count } of versions) {
      if (error * pixels >= away * FAR_PIXELS) continue;
      out.start = start;
      out.count = count;
      return;
    }
  };
}
