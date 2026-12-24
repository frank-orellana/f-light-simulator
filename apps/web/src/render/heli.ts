// A helicopter's rotors in motion: the main rotor's head tilts with the cyclic and its blades turn
// in it, the tail rotor turns beside the fin, and each gives way to a blur disc when fast. Its
// model's rotors hang on these heads. Body axes, metres, from the flight data (HeliShape).
import type { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { HeliShape } from '@f-light/core/aircraft';
import type { AircraftState } from '@f-light/core/flightModel';
import { COCKPIT_LAYER, EXTERIOR_LAYER } from './cameras';
import { PROP_DISC } from './movingParts';

export interface HeliModel {
  node: TransformNode;
  update(state: AircraftState): void;
  /** Takes on its loaded model, by its nodes: prop_0 is the main rotor, tail_rotor the tail's. */
  wear(nodes: readonly TransformNode[]): void;
  dispose(): void;
}

/** Above this rotor speed (a share of 100 %) the blades blur into a disc. */
const BLUR = 0.3;

/** A helicopter's turning heads and blur discs, for its model's rotors to hang on (wear). */
export function buildHeli(scene: Scene, parent: TransformNode, { cabin, rotor, tail }: HeliShape): HeliModel {
  const node = new TransformNode('heliHeads', scene);
  node.parent = parent;
  const blurOf = (alpha: number) => {
    const material = Object.assign(new StandardMaterial('rotorBlur', scene), { diffuseColor: new Color3(0.22, 0.22, 0.24), specularColor: Color3.Black(), alpha });
    material.freeze();
    return material;
  };
  // A rotor's blur: darker and denser than a small prop's, seen from far behind.
  const blur = blurOf(0.4);
  // From right under it, a faint one: it covers the top of the pilot's or the FPV camera's picture.
  const blurInside = blurOf(0.16);
  const discOn = (head: TransformNode, radius: number, tessellation: number) => {
    const disc = MeshBuilder.CreateDisc(PROP_DISC, { radius, tessellation, sideOrientation: Mesh.DOUBLESIDE }, scene);
    disc.material = blur;
    disc.parent = head;
    disc.isVisible = false; // stopped until the first update
    return disc;
  };

  // The main rotor: the head tilts with the disc, the blades turn within it.
  const head = new TransformNode('rotorHead', scene);
  head.parent = node;
  head.position.set(...rotor.hub);
  const spinner = new TransformNode('rotorSpin', scene);
  spinner.parent = head;
  const disc = discOn(head, rotor.radius, 48);
  disc.rotation.x = Math.PI / 2; // facing up
  disc.layerMask = EXTERIOR_LAYER;
  const discInside = disc.clone(PROP_DISC, head);
  discInside.material = blurInside;
  discInside.layerMask = COCKPIT_LAYER;

  // Tail rotor beside the fin, turning about the body's x.
  const tailHead = new TransformNode('tailRotor', scene);
  tailHead.parent = node;
  tailHead.position.set(tail.at[0] - 0.072 * cabin.size[1], tail.at[1], tail.at[2]);
  const tailDisc = discOn(tailHead, tail.radius, 24);
  tailDisc.rotation.y = Math.PI / 2; // facing sideways
  /** The rotors standing still or slow, hidden behind their blur when fast. */
  let turning: TransformNode[] = [];

  return {
    node,
    update({ parts, rotor: r }) {
      if (!parts) return;
      // Forward tilt is positive about x, a right tilt negative about z (core's axes).
      head.rotation.x = parts.discPitch ?? 0;
      head.rotation.z = -(parts.discRoll ?? 0);
      spinner.rotation.y = parts.rotor ?? 0;
      tailHead.rotation.x = parts.tailRotor ?? 0;
      const blurred = (r?.rpm ?? 0) > BLUR;
      for (const b of turning) b.setEnabled(!blurred);
      disc.isVisible = discInside.isVisible = tailDisc.isVisible = blurred;
    },
    wear(nodes) {
      const on = [['prop_0', spinner], ['tail_rotor', tailHead]] as const;
      for (const mesh of node.getChildMeshes()) if (mesh.name !== PROP_DISC) mesh.dispose();
      // Hung on the heads as they are at rest, then turned with them from the next update.
      for (const at of [head, spinner, tailHead]) at.rotation.setAll(0);
      turning = on.flatMap(([name, at]) => {
        const rotor = nodes.find((n) => n.name === name);
        rotor?.setParent(at);
        return rotor ?? [];
      });
    },
    dispose() {
      node.dispose();
      blur.dispose();
      blurInside.dispose();
    },
  };
}
