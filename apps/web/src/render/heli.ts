// A helicopter drawn from simple shapes until its model has loaded (or if it fails to): bubble
// cabin, tail boom, fin and stabiliser, skids, mast, main rotor (blades and a blur disc that tilts
// with the cyclic) and the tail rotor. Body axes, metres, from the flight data (HeliShape). Its
// model takes the shapes' place, its rotors on the same turning heads.
import type { Scene } from '@babylonjs/core/scene';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { HeliShape } from '@f-light/core/aircraft';
import type { AircraftState } from '@f-light/core/flightModel';
import { EXTERIOR_LAYER } from './cameras';
import { PROP_DISC } from './movingParts';

export interface HeliPaint { body: StandardMaterial; blades: StandardMaterial; trim: StandardMaterial; dark: StandardMaterial; blur: StandardMaterial }

export interface HeliModel {
  node: TransformNode;
  update(state: AircraftState): void;
  /** Takes on its loaded model, by its nodes: prop_0 is the main rotor, tail_rotor the tail's. */
  wear(nodes: readonly TransformNode[]): void;
  dispose(): void;
}

/** Above this rotor speed (a share of 100 %) the blades blur into a disc. */
const BLUR = 0.3;

/** inGame: the cabin and the rotor's blur are hidden from the cockpit camera (the pilot looks out through them); off
 *  for the menu's preview, whose camera draws every layer the same. */
export function buildHeli(scene: Scene, parent: TransformNode, shape: HeliShape, paint: HeliPaint, inGame = true): HeliModel {
  const node = new TransformNode('heliShapes', scene);
  node.parent = parent;
  const { cabin, rotor, tail, skids } = shape;
  const [w, h, l] = cabin.size;
  const add = <T extends Mesh>(mesh: T, material: StandardMaterial, at: Vector3, to: TransformNode = node) => {
    mesh.material = material;
    mesh.position.copyFrom(at);
    mesh.parent = to;
    return mesh;
  };
  /** A tube from a to b. */
  const tube = (name: string, a: Vector3, b: Vector3, diameter: number, material: StandardMaterial) => {
    const d = b.subtract(a);
    const mesh = add(MeshBuilder.CreateCylinder(name, { height: d.length(), diameter, tessellation: 10 }, scene), material, a.add(d.scale(0.5)));
    mesh.rotationQuaternion = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), d.normalize(), mesh.rotationQuaternion);
    return mesh;
  };

  // The cabin, hidden from the cockpit camera (the pilot looks out through it).
  const bubble = add(MeshBuilder.CreateSphere('cabin', { diameterX: w, diameterY: h, diameterZ: l, segments: 12 }, scene), paint.body, new Vector3(...cabin.at));
  if (inGame) bubble.layerMask = EXTERIOR_LAYER;

  // Boom from the cabin's back to the tail rotor; fin and stabiliser at its end.
  const boom = 0.12 * h;
  const tailAt = new Vector3(...tail.at);
  tube('boom', new Vector3(0, cabin.at[1], cabin.at[2] - 0.4 * l), tailAt, boom, paint.trim);
  add(MeshBuilder.CreateBox('fin', { width: 0.2 * boom, height: tail.radius, depth: 0.8 * tail.radius }, scene), paint.trim, tailAt.add(new Vector3(0, 0.1 * tail.radius, 0.3 * tail.radius)));
  add(MeshBuilder.CreateBox('stabiliser', { width: 3 * tail.radius, height: 0.15 * boom, depth: tail.radius }, scene), paint.trim, tailAt.add(new Vector3(0, -0.2 * tail.radius, 2.5 * tail.radius)));

  // Skids, on struts up to the cabin floor.
  const tube$ = 0.04 * h;
  for (const x of [-skids.track / 2, skids.track / 2]) {
    tube('skid', new Vector3(x, -skids.height, skids.back), new Vector3(x, -skids.height, skids.front), tube$, paint.dark);
    for (const z of [skids.back * 0.6, skids.front * 0.6]) {
      tube('strut', new Vector3(x, -skids.height, z), new Vector3(x * 0.4, cabin.at[1] - 0.4 * h, z), tube$, paint.dark);
    }
  }

  // Mast and main rotor: the head tilts with the disc, the blades turn within it.
  const hub = new Vector3(...rotor.hub);
  tube('mast', new Vector3(0, cabin.at[1] + 0.3 * h, hub.z), hub, 0.05 * h, paint.dark);
  const head = new TransformNode('rotorHead', scene);
  head.parent = node;
  head.position.copyFrom(hub);
  const spinner = new TransformNode('rotorSpin', scene);
  spinner.parent = head;
  const chord = 0.05 * rotor.radius;
  const blades: Mesh[] = [];
  for (let i = 0; i < rotor.blades; i++) {
    const turn = new TransformNode('blade', scene);
    turn.parent = spinner;
    turn.rotation.y = (2 * Math.PI * i) / rotor.blades;
    blades.push(add(MeshBuilder.CreateBox('blade', { width: chord, height: 0.12 * chord, depth: rotor.radius }, scene), paint.blades, new Vector3(0, 0, rotor.radius / 2), turn));
  }
  const disc = add(MeshBuilder.CreateDisc(PROP_DISC, { radius: rotor.radius, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE }, scene), paint.blur, Vector3.Zero(), head);
  disc.rotation.x = Math.PI / 2; // facing up
  // Just over the FPV camera it would cover the top of its picture: a real one barely sees the blur.
  if (inGame) disc.layerMask = EXTERIOR_LAYER;

  // Tail rotor beside the fin, turning about the body's x.
  const tailHead = new TransformNode('tailRotor', scene);
  tailHead.parent = node;
  tailHead.position.copyFrom(tailAt.add(new Vector3(-0.6 * boom, 0, 0)));
  const tailDisc = add(MeshBuilder.CreateDisc(PROP_DISC, { radius: tail.radius, tessellation: 24, sideOrientation: Mesh.DOUBLESIDE }, scene), paint.blur, Vector3.Zero(), tailHead);
  tailDisc.rotation.y = Math.PI / 2; // facing sideways
  const tailBlade = add(MeshBuilder.CreateBox('tailBlade', { width: 0.1 * boom, height: 2 * tail.radius, depth: 0.15 * tail.radius }, scene), paint.blades, Vector3.Zero(), tailHead);
  disc.isVisible = tailDisc.isVisible = false; // stopped until the first update
  /** The rotors standing still or slow, hidden behind their blur when fast. */
  let turning: TransformNode[] = [...blades, tailBlade];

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
      disc.isVisible = tailDisc.isVisible = blurred;
    },
    wear(nodes) {
      const on = [['prop_0', spinner], ['tail_rotor', tailHead]] as const;
      for (const mesh of node.getChildMeshes()) if (mesh !== disc && mesh !== tailDisc) mesh.dispose();
      // Hung on the heads as they are at rest, then turned with them from the next update.
      for (const at of [head, spinner, tailHead]) at.rotation.setAll(0);
      turning = on.flatMap(([name, at]) => {
        const rotor = nodes.find((n) => n.name === name);
        rotor?.setParent(at);
        return rotor ?? [];
      });
    },
    dispose() {
      node.dispose(false, false); // shared materials stay
    },
  };
}
