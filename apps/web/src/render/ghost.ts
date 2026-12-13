// The race ghost: a see-through copy of the flown aircraft, flying a recorded lap
// (core race/recording.ts). Built from the aircraft's own meshes, sharing their geometry.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Quat, Vec3 } from '@f-light/core/math';
import { COCKPIT_LAYER, DEFAULT_LAYERS } from './cameras';

export interface Ghost {
  /** Where the ghost is; null hides it. */
  show(pose: { position: Vec3; orientation: Quat } | null): void;
  /** The aircraft's look changed (another aircraft, its model loaded): copied again when next shown. */
  invalidate(): void;
  dispose(): void;
}

/** skip: meshes of the aircraft not to copy (prop blur discs). */
export function createGhost(scene: Scene, plane: TransformNode, skip: (mesh: Mesh) => boolean): Ghost {
  const node = new TransformNode('raceGhost', scene);
  node.rotationQuaternion = new Quaternion();
  node.setEnabled(false);
  const material = new StandardMaterial('raceGhostMat', scene);
  material.disableLighting = true;
  material.emissiveColor = new Color3(1, 0.3, 0.85); // apart from the sky, the blue guide and the orange gates
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.alpha = 0.6;
  material.backFaceCulling = false;
  material.freeze();
  let built = false;
  const inverse = new Matrix(), relative = new Matrix();
  const scaling = new Vector3(), rotation = new Quaternion(), position = new Vector3();

  function clear() {
    for (const mesh of node.getChildMeshes()) mesh.dispose(false, false);
    built = false;
  }

  /** Copies the aircraft's outside meshes where they sit on it, flattened under the ghost's node. */
  function build() {
    clear();
    plane.computeWorldMatrix(true).invertToRef(inverse);
    for (const mesh of plane.getChildMeshes()) {
      if (!(mesh instanceof Mesh) || !mesh.geometry || !mesh.isEnabled() || !mesh.isVisible) continue;
      if (mesh.layerMask === COCKPIT_LAYER || skip(mesh)) continue;
      mesh.computeWorldMatrix(true).multiplyToRef(inverse, relative);
      const copy = mesh.clone(`ghost_${mesh.name}`, null, true);
      if (!copy) continue;
      copy.unfreezeWorldMatrix();
      copy.parent = node;
      relative.decompose(scaling, rotation, position);
      copy.position.copyFrom(position);
      copy.rotationQuaternion = rotation.clone();
      copy.scaling.copyFrom(scaling);
      copy.material = material;
      copy.layerMask = DEFAULT_LAYERS; // seen from the cockpit too
      copy.isPickable = false;
      copy.receiveShadows = false;
    }
    built = true;
  }

  return {
    show(pose) {
      if (!pose) {
        node.setEnabled(false);
        return;
      }
      if (!built) build();
      node.position.set(...pose.position);
      node.rotationQuaternion!.set(...pose.orientation);
      node.setEnabled(true);
    },
    invalidate() {
      if (built) clear();
    },
    dispose() {
      clear();
      node.dispose();
      material.dispose();
    },
  };
}
