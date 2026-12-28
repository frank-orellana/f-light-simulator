// A loaded model's parts that never move relative to the aircraft, merged into one mesh per
// material and layer: one draw each in place of one per part (a model has some twenty parts
// but only five to eight materials). The picture is the same: the same vertices and materials.
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

/**
 * Merges the model's still meshes under plane, in its frame. keep: the meshes looked up by
 * name later (moving parts, highlighted parts, the FPV camera), kept as they are with all
 * below them. Run after the moving parts are found and every mesh's layer is set.
 */
export function mergeStillParts(plane: TransformNode, meshes: readonly AbstractMesh[], keep: (node: TransformNode) => boolean) {
  // Top down, each node from its parent's fresh matrix.
  plane.computeWorldMatrix(true);
  for (const node of plane.getDescendants(false)) (node as TransformNode).computeWorldMatrix?.(true);
  const kept = (mesh: AbstractMesh) => {
    for (let node: TransformNode | null = mesh; node && node !== plane; node = node.parent as TransformNode | null) {
      if (keep(node)) return true;
    }
    return false;
  };
  const groups = new Map<string, Mesh[]>();
  for (const mesh of meshes) {
    if (!(mesh instanceof Mesh) || !mesh.geometry || !mesh.material || mesh.isDisposed()) continue;
    if (!mesh.isEnabled() || !mesh.isVisible || mesh.visibility !== 1 || mesh.getChildren().length > 0) continue;
    if (mesh.morphTargetManager || mesh.skeleton || mesh.instances.length > 0 || mesh.hasThinInstances || kept(mesh)) continue;
    const kinds = mesh.getVerticesDataKinds().sort().join();
    const key = `${mesh.material.uniqueId}|${mesh.layerMask}|${mesh.receiveShadows}|${mesh.sideOrientation}|${kinds}`;
    const group = groups.get(key);
    if (group) group.push(mesh);
    else groups.set(key, [mesh]);
  }
  const toPlane = plane.getWorldMatrix().clone().invert();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const { layerMask, receiveShadows, material } = group[0];
    // Baked in world space, then brought back into the aircraft's frame.
    const merged = Mesh.MergeMeshes(group, true, true);
    if (!merged) continue;
    merged.name = `still_${material!.name}`;
    merged.bakeTransformIntoVertices(toPlane);
    merged.parent = plane;
    merged.layerMask = layerMask;
    merged.receiveShadows = receiveShadows;
  }
}
