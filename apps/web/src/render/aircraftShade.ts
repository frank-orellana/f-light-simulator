// The aircraft's shadow falls on a few meshes at a time, those down the sunlight from it, but each
// mesh that may show it works out where it is, at every corner and in every pixel. Over Boston on
// Medium that was a tenth of a phone's frame. So the rest are drawn without, until it comes near.
import type { Plane } from '@babylonjs/core/Maths/math.plane';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { magnitude } from '@f-light/core/math';

/** The shadow is asked for this near it (m, past an airliner's wing tips), and let go of a little farther. */
const NEAR = 40, LEFT = 60;

/** How far something round, at (x, y, z), is from the line down the sunlight from `at`, less its radius. */
export function fromShadow(at: Vector3, sunlight: Vector3, x: number, y: number, z: number, radius: number): number {
  const dx = x - at.x, dy = y - at.y, dz = z - at.z;
  const size = magnitude(sunlight.x, sunlight.y, sunlight.z) || 1;
  const along = Math.max(0, (dx * sunlight.x + dy * sunlight.y + dz * sunlight.z) / size) / size;
  return magnitude(dx - sunlight.x * along, dy - sunlight.y * along, dz - sunlight.z * along) - radius;
}

/** Meshes that see to this themselves (batch.ts): left as they are here. */
export const choosesItself = new WeakSet<AbstractMesh>();

/** Meshes drawn without the aircraft's shadow for now, it being far from them. */
const without = new WeakSet<AbstractMesh>();
/** Those drawn without it for good: another of their batch shows it for them (batch.ts). */
const never = new WeakSet<AbstractMesh>();
export const leaveAircraftOut = (mesh: AbstractMesh) => { never.add(mesh); };
/** Whether the scenery's shadows fall on it (sceneryShade.ts): they do where only the aircraft's is left out. */
export const showsShade = (mesh: AbstractMesh) => mesh.receiveShadows || without.has(mesh) || never.has(mesh);

/** Where the aircraft's shadow falls in a scene, while only what is near it shows it. */
const lines = new WeakMap<Scene, { at: Vector3; sunlight: Vector3 }>();
/** Whether a mesh is to be drawn with the aircraft's shadow, for these planes of a camera: for those a batch draws (batch.ts). */
export function shadowNear(scene: Scene, mesh: AbstractMesh, planes: readonly Plane[]): boolean {
  const line = lines.get(scene);
  if (!line) return true;
  const { centerWorld: c, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
  return fromShadow(line.at, line.sunlight, c.x, c.y, c.z, radiusWorld) < NEAR && isSpotSeen(line.at, line.sunlight, mesh, planes);
}

/** Whether these planes of a camera have in them any of where the shadow can fall on a mesh: down the sunlight, between its top and its foot. */
export function isSpotSeen(at: Vector3, sunlight: Vector3, mesh: AbstractMesh, planes: readonly Plane[]): boolean {
  if (sunlight.y > -0.05) return true; // the sun so low that it falls anywhere
  const { minimumWorld: low, maximumWorld: high } = mesh.getBoundingInfo().boundingBox;
  const from = Math.max(0, (high.y - at.y) / sunlight.y), to = Math.max(0, (low.y - at.y) / sunlight.y), middle = (from + to) / 2;
  const x = at.x + sunlight.x * middle, y = at.y + sunlight.y * middle, z = at.z + sunlight.z * middle;
  const reach = (to - from) / 2 * magnitude(sunlight.x, sunlight.y, sunlight.z) + NEAR;
  for (const { normal: n, d } of planes) if (n.x * x + n.y * y + n.z * z + d <= -reach) return false; // asked for each ground tile, each frame: no function made for it
  return true;
}

/** Has a frozen material look again at how it draws this mesh, as Material.markDirty has it for all it is on. */
export function redraw(mesh: AbstractMesh) {
  for (const sub of mesh.subMeshes) {
    for (const drawn of (sub as unknown as { _drawWrappers: ({ _wasPreviouslyReady: boolean } | undefined)[] })._drawWrappers) if (drawn) drawn._wasPreviouslyReady = false;
  }
}

export function createAircraftShade(scene: Scene) {
  /** Materials whose shader with the shadow is made: making it as the aircraft nears a wall would hold a frame. */
  const made = new WeakSet();
  const isMade = (mesh: AbstractMesh) => {
    const { material } = mesh;
    if (!material) return false;
    if (!made.has(material) && mesh.subMeshes.every((sub: SubMesh) => sub.effect?.isReady())) made.add(material);
    return made.has(material);
  };
  const set = (mesh: AbstractMesh, on: boolean) => {
    if (on) without.delete(mesh);
    else without.add(mesh);
    mesh.receiveShadows = on;
    redraw(mesh);
  };
  /**
   * Whether the shader it now needs is made. isReadyForSubMesh says yes sooner, and draws with the one
   * before meanwhile, which here lacks its shadow map: but what it is to draw then stays to be done (isDirty).
   */
  const canDraw = (mesh: AbstractMesh) => mesh.subMeshes.every((sub) => mesh.material!.isReadyForSubMesh(mesh, sub, mesh.hasThinInstances) && !sub.materialDefines?.isDirty);
  /** Materials with a shader still being made, this frame. */
  const waiting = new Set<object>();
  return {
    /** Before the scene is drawn, for what is about to be: the aircraft at this place. Whether any of it shows the shadow. */
    update(at: Vector3, sunlight: Vector3): boolean {
      const { data, length } = scene.getActiveMeshes(), planes = scene.frustumPlanes;
      let shown = false;
      waiting.clear();
      lines.set(scene, { at, sunlight });
      for (let i = 0; i < length; i++) {
        const mesh = data[i], off = without.has(mesh);
        if (choosesItself.has(mesh)) { shown ||= mesh.receiveShadows; continue; } // drawn only with some that show it
        if (!off && !mesh.receiveShadows || !mesh.subMeshes?.length) continue;
        const { centerWorld: c, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
        const away = fromShadow(at, sunlight, c.x, c.y, c.z, radiusWorld);
        if (off && away < NEAR) set(mesh, true);
        else if (!off && away > LEFT && isMade(mesh) && !waiting.has(mesh.material!)) {
          set(mesh, false);
          if (canDraw(mesh)) continue;
          set(mesh, true);
          waiting.add(mesh.material!); // asked again the next frame
        }
        shown ||= isSpotSeen(at, sunlight, mesh, planes);
      }
      return shown;
    },
    /** Every mesh as it was. */
    restore() {
      lines.delete(scene);
      for (const mesh of scene.meshes) if (without.has(mesh)) set(mesh, true);
    },
  };
}
