// The model's moving parts (tools/models/airplane.py names them, pivots on the hinges): the
// control surfaces turn about their hinge, the prop spins, and when it spins faster than a
// screen can show, the blades give way to a faint disc. A few rotations a frame.
import type { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { AircraftState, MovingParts } from '@f-light/core/flightModel';

/** Above this the blades would strobe at 60 frames a second: the disc is shown instead. */
export const BLUR_RPM = 300;
/** The disc's mesh name: it casts no shadow (a turning prop's is a faint blur). */
export const PROP_DISC = 'propDisc';

/**
 * Each part turns about its node's own axis: hinges lie along local X (glTF keeps Blender's
 * X); the prop's spin axis, Blender's local Z, is glTF's local Y. sign: how the model's
 * handedness maps our angles (measured: each part's centre, deflected, in the plane's axes).
 */
const PARTS: { name: string; axis: Vector3; angle: (p: MovingParts) => number }[] = [
  { name: 'aileron_L', axis: Vector3.Right(), angle: (p) => -p.aileronLeft }, // its hinge points the other way
  { name: 'aileron_R', axis: Vector3.Right(), angle: (p) => p.aileronRight },
  { name: 'elevator', axis: Vector3.Right(), angle: (p) => p.elevator },
  { name: 'rudder', axis: Vector3.Right(), angle: (p) => -p.rudder },
  { name: 'prop', axis: Vector3.Up(), angle: (p) => p.prop },
];

export interface MovingModel {
  update(state: AircraftState): void;
  dispose(): void;
}

/** Finds the moving parts among a loaded model's nodes. plane: the aircraft's node. */
export function moveParts(scene: Scene, plane: TransformNode, nodes: readonly TransformNode[]): MovingModel {
  const turn = new Quaternion();
  const found = PARTS.flatMap((part) => {
    const node = nodes.find((n) => n.name === part.name);
    if (!node) return [];
    const base = (node.rotationQuaternion ?? Quaternion.FromEulerVector(node.rotation)).clone();
    node.rotationQuaternion = base.clone();
    return [{ ...part, node, base }];
  });

  // The disc: as wide as the blades, where they turn, facing forward.
  const prop = found.find((p) => p.name === 'prop')?.node as AbstractMesh | undefined;
  let disc: Mesh | undefined;
  if (prop?.getBoundingInfo) {
    prop.computeWorldMatrix(true);
    const box = prop.getBoundingInfo().boundingBox;
    const diameter = 2 * Math.max(box.extendSizeWorld.x, box.extendSizeWorld.y);
    disc = MeshBuilder.CreateDisc(PROP_DISC, { radius: diameter / 2, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE }, scene);
    const material = new StandardMaterial('propDisc', scene);
    material.diffuseColor = new Color3(0.1, 0.1, 0.1);
    material.specularColor = Color3.Black();
    material.alpha = 0.22;
    disc.material = material;
    disc.parent = plane;
    const toPlane = plane.computeWorldMatrix(true).clone().invert();
    disc.position = Vector3.TransformCoordinates(box.centerWorld, toPlane);
    disc.setEnabled(false);
  }

  return {
    update(state) {
      const parts = state.parts;
      if (!parts) return;
      const blur = (state.power?.rpm ?? 0) > BLUR_RPM;
      for (const p of found) {
        if (p.name === 'prop') p.node.setEnabled(!blur);
        Quaternion.RotationAxisToRef(p.axis, p.angle(parts), turn);
        p.base.multiplyToRef(turn, p.node.rotationQuaternion!);
      }
      disc?.setEnabled(blur);
    },
    dispose() {
      disc?.material?.dispose();
      disc?.dispose();
    },
  };
}

