// The model's moving parts (apps/tools/asset-pipeline/models/airplane.py names them, pivots on the hinges): the
// control surfaces turn about their hinge, the prop spins, and when it spins faster than a
// screen can show, the blades give way to a faint disc; spoiler panels rise from the wing.
// A few rotations a frame.
import type { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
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
  { name: 'flap_L', axis: Vector3.Right(), angle: (p) => -p.flap }, // as the ailerons: both go down
  { name: 'flap_R', axis: Vector3.Right(), angle: (p) => p.flap },
  { name: 'elevator', axis: Vector3.Right(), angle: (p) => p.elevator },
  { name: 'rudder', axis: Vector3.Right(), angle: (p) => -p.rudder },
  { name: 'prop', axis: Vector3.Up(), angle: (p) => p.prop },
];

/** A quad's prop, or a helicopter's main rotor (prop_0) or tail rotor. */
const ROTOR = /^(prop_\d+|tail_rotor)$/;
/** Whether a model's node moves: a control surface, the prop or a rotor. */
export const isMovingPart = (name: string) => PARTS.some((p) => p.name === name) || ROTOR.test(name);

export interface MovingModel {
  update(state: AircraftState): void;
  dispose(): void;
}

/**
 * How far a turning part reaches from its shaft, its node's y, in the plane's metres. A part in
 * several materials is a node with a mesh for each.
 */
function reachOf(node: TransformNode): number {
  let reach = 0;
  for (const mesh of [node, ...node.getChildMeshes()]) {
    if (!('getBoundingInfo' in mesh) || !(mesh as AbstractMesh).getTotalVertices()) continue;
    const { minimum, maximum } = (mesh as AbstractMesh).getBoundingInfo().boundingBox;
    reach = Math.max(reach, -minimum.x, maximum.x, -minimum.z, maximum.z);
  }
  return reach;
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
  const prop = found.find((p) => p.name === 'prop')?.node;
  let disc: Mesh | undefined;
  if (prop) {
    prop.computeWorldMatrix(true);
    disc = MeshBuilder.CreateDisc(PROP_DISC, { radius: reachOf(prop), tessellation: 48, sideOrientation: Mesh.DOUBLESIDE }, scene);
    const material = new StandardMaterial('propDisc', scene);
    material.diffuseColor = new Color3(0.1, 0.1, 0.1);
    material.specularColor = Color3.Black();
    material.alpha = 0.22;
    material.freeze(); // never changed
    disc.material = material;
    disc.parent = plane;
    const toPlane = plane.computeWorldMatrix(true).clone().invert();
    disc.position = Vector3.TransformCoordinates(prop.getAbsolutePosition(), toPlane);
    disc.setEnabled(false);
  }

  // A quad's props (prop_0, prop_1, ...): shown standing still; spinning, a pale disc each,
  // facing up, as wide as the blades.
  const rotors = nodes.filter((n) => /^prop_\d+$/.test(n.name));
  let rotorBlur: StandardMaterial | undefined;
  const rotorDiscs = rotors.map((rotor) => {
    if (!rotorBlur) {
      rotorBlur = Object.assign(new StandardMaterial('rotorDisc', scene), {
        diffuseColor: new Color3(0.6, 0.62, 0.6), specularColor: Color3.Black(), alpha: 0.25,
      });
      rotorBlur.freeze(); // never changed
    }
    rotor.computeWorldMatrix(true);
    const d = MeshBuilder.CreateDisc(PROP_DISC, {
      radius: reachOf(rotor), tessellation: 32, sideOrientation: Mesh.DOUBLESIDE,
    }, scene);
    d.rotation.x = Math.PI / 2;
    d.material = rotorBlur;
    d.parent = plane;
    d.position = Vector3.TransformCoordinates(rotor.getAbsolutePosition(), plane.computeWorldMatrix(true).clone().invert());
    d.setEnabled(false);
    return d;
  });

  const spoilers = spoilerPanels(scene, plane, nodes);

  return {
    update(state) {
      const blur = (state.power?.rpm ?? 0) > BLUR_RPM;
      for (const rotor of rotors) rotor.setEnabled(!blur);
      for (const d of rotorDiscs) d.setEnabled(blur);
      const parts = state.parts;
      if (!parts) return;
      for (const p of found) {
        if (p.name === 'prop') p.node.setEnabled(!blur);
        Quaternion.RotationAxisToRef(p.axis, p.angle(parts), turn);
        p.base.multiplyToRef(turn, p.node.rotationQuaternion!);
      }
      disc?.setEnabled(blur);
      const up = parts.spoiler ?? 0;
      for (const hinge of spoilers) {
        hinge.setEnabled(up > 0.01); // down, they lie in the wing's skin
        hinge.rotation.x = up;
      }
    },
    dispose() {
      disc?.material?.dispose();
      disc?.dispose();
      for (const d of rotorDiscs) d.dispose();
      for (const hinge of spoilers) (hinge.parent as TransformNode).dispose(); // the panels share the wing's material
      rotorBlur?.dispose();
    },
  };
}


/**
 * Spoiler panels on top of each inner wing panel (wing_L_inner, wing_R_inner), drawn here
 * rather than in the model: a thin plate over the middle of the panel, hinged at its front
 * edge, ahead of the flaps. Laid along the panel's top, dihedral included.
 */
function spoilerPanels(scene: Scene, plane: TransformNode, nodes: readonly TransformNode[]): TransformNode[] {
  const toPlane = plane.computeWorldMatrix(true).clone().invert();
  return (['L', 'R'] as const).flatMap((tag) => {
    const wing = nodes.find((n): n is AbstractMesh => n.name === `wing_${tag}_inner` && 'getBoundingInfo' in n);
    if (!wing) return [];
    wing.computeWorldMatrix(true);
    const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const corner of wing.getBoundingInfo().boundingBox.vectorsWorld) {
      const p = Vector3.TransformCoordinates(corner, toPlane);
      min.minimizeInPlace(p);
      max.maximizeInPlace(p);
    }
    const width = max.x - min.x, depth = max.z - min.z;
    if (width <= 0 || depth <= 0) return [];
    // The airfoil's thickness, about 12% of its chord; the rest of the box's height is dihedral.
    const thick = Math.min(0.12 * depth, max.y - min.y), rise = max.y - min.y - thick;
    const side = tag === 'R' ? 1 : -1;
    const from = 0.25, to = 0.85; // of the panel's span, from the root
    const plateWidth = (to - from) * width, plateDepth = 0.2 * depth;
    const mid = (from + to) / 2;
    const hinge = new TransformNode(`spoilerHinge_${tag}`, scene);
    hinge.parent = plane;
    hinge.position.set(
      side > 0 ? min.x + mid * width : max.x - mid * width,
      min.y + thick + mid * rise + 0.003,
      max.z - 0.45 * depth, // its front edge, behind the thickest part of the wing
    );
    // Turned about the hinge line so it lies on the dihedral; then raised about its own X.
    const dihedral = Math.atan2(rise, width);
    const roll = new TransformNode(`spoilerRoll_${tag}`, scene);
    roll.parent = plane;
    roll.position.copyFrom(hinge.position);
    roll.rotation.z = side * dihedral;
    hinge.parent = roll;
    hinge.position.setAll(0);
    const plate = MeshBuilder.CreateBox(`spoiler_${tag}`, { width: plateWidth, height: 0.004 * Math.max(1, width), depth: plateDepth }, scene);
    plate.material = wing.material;
    plate.parent = hinge;
    plate.position.z = -plateDepth / 2; // trailing back from the hinge, so +x rotation lifts it
    hinge.setEnabled(false);
    return [hinge];
  });
}
