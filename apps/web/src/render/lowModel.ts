// An aircraft drawn from its model file in low detail (core model/mesh.ts), at once and in plain
// paints: what shows until its glTF model has loaded and can be drawn, or if it fails to. On a slow
// phone that takes seconds, most of them for the real one's shaders; these paints are the scenery's.
import { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AircraftState } from '@f-light/core/flightModel';
import { balanceOf } from '@f-light/core/model/aircraft';
import { withoutCovered } from '@f-light/core/model/covered';
import { modelMeshes, type Moving } from '@f-light/core/model/mesh';
import type { Model } from '@f-light/core/model/model';
import { COCKPIT_LAYER, EXTERIOR_LAYER } from './cameras';
import { inFront } from './field';
import { BLUR_RPM, PROP_DISC } from './movingParts';

export interface LowModel {
  /** Its propellers and rotors, each a node on its shaft, named as in the glTF model; the rest stands still. */
  rotors: TransformNode[];
  /** Whether it has a cockpit of its own. */
  cockpit: boolean;
  /** Fast propellers give way to a faint disc. */
  update(state: AircraftState): void;
  dispose(): void;
}

/** These paints under the game's sun are lighter than the glTF model's: darkened to match, so the change is not a blink. */
const DIM = 0.72;
const TURNS = /^(prop|tail_rotor)/;

/** discs: whether its propellers blur here (a helicopter's rotors have their own, heli.ts). */
export function buildLowModel(scene: Scene, parent: TransformNode, model: Model, discs = true): LowModel {
  const node = new TransformNode('lowModel', scene);
  node.parent = parent;
  const origin = balanceOf(model) ?? [0, 0, 0];
  const materials = new Map<string, StandardMaterial>();
  const paint = (name: string) => {
    let m = materials.get(name);
    if (m) return m;
    const look = model.materials[name];
    m = new StandardMaterial(name, scene);
    m.diffuseColor = Color3.FromHexString(look.colour).scale(DIM);
    m.specularColor = Color3.Black();
    m.emissiveColor = Color3.FromHexString(look.colour).scale(look.glow ?? 0);
    m.alpha = look.opacity ?? 1;
    m.backFaceCulling = !look.bothSides;
    if (name === 'glass') inFront(m);
    m.freeze(); // never changed
    materials.set(name, m);
    return m;
  };

  interface Batch { material: string; layer?: number; shaft?: Moving; positions: number[]; normals: number[]; indices: number[] }
  const batches = new Map<string, Batch>();
  const parts = withoutCovered(modelMeshes(model, 'low').filter((p) => p.seen !== 'never'), model.materials);
  // The pilot sits in it: with none in low detail, the full one.
  if (!parts.some((p) => p.seen === 'pilot')) parts.push(...modelMeshes(model, 'high').filter((p) => p.seen === 'pilot'));
  const cockpit = parts.some((p) => p.seen === 'pilot');
  for (const part of parts) {
    const shaft = part.moving && TURNS.test(part.moving.name) ? part.moving : undefined;
    const layer = part.seen === 'pilot' ? COCKPIT_LAYER : part.seen === 'outside' || part.material === 'glass' ? EXTERIOR_LAYER : undefined;
    const key = `${shaft?.name} ${layer} ${part.material}`;
    let batch = batches.get(key);
    if (!batch) batches.set(key, batch = { material: part.material, layer, shaft, positions: [], normals: [], indices: [] });
    const from = batch.positions.length / 3, at = shaft?.at ?? origin;
    part.positions.forEach((v, i) => batch.positions.push(v - at[i % 3]));
    for (const v of part.normals) batch.normals.push(v);
    for (const i of part.indices) batch.indices.push(i + from);
  }

  const rotors = new Map<string, TransformNode>(), blurs: Mesh[] = [];
  let blur: StandardMaterial | undefined;
  for (const { material, layer, shaft, ...data } of batches.values()) {
    const mesh = new Mesh(`low_${material}`, scene);
    Object.assign(new VertexData(), data).applyToMesh(mesh);
    mesh.material = paint(material);
    mesh.sideOrientation = Material.ClockWiseSideOrientation;
    if (layer !== undefined) mesh.layerMask = layer;
    mesh.parent = node;
    if (!shaft) continue;
    let rotor = rotors.get(shaft.name);
    if (!rotor) {
      rotors.set(shaft.name, rotor = new TransformNode(shaft.name, scene));
      rotor.parent = node;
      rotor.position.set(shaft.at[0] - origin[0], shaft.at[1] - origin[1], shaft.at[2] - origin[2]);
    }
    mesh.parent = rotor;
  }
  if (discs) {
    for (const rotor of rotors.values()) {
      blur ??= Object.assign(new StandardMaterial('lowBlur', scene), { diffuseColor: new Color3(0.4, 0.42, 0.4), specularColor: Color3.Black(), alpha: 0.25 });
      const reach = Math.max(...rotor.getChildMeshes().flatMap((m) => { const { minimum: a, maximum: b } = m.getBoundingInfo(); return [-a.x, b.x]; }));
      const disc = MeshBuilder.CreateDisc(PROP_DISC, { radius: reach, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, scene);
      if (rotor.name !== 'prop') disc.rotation.x = Math.PI / 2; // a drone's face up
      disc.material = blur;
      disc.parent = node;
      disc.position.copyFrom(rotor.position);
      disc.setEnabled(false);
      blurs.push(disc);
    }
  }

  return {
    rotors: [...rotors.values()],
    cockpit,
    update(state) {
      if (!discs) return;
      const fast = (state.power?.rpm ?? 0) > BLUR_RPM;
      for (const rotor of rotors.values()) rotor.setEnabled(!fast);
      for (const disc of blurs) disc.setEnabled(fast);
    },
    dispose() {
      for (const rotor of rotors.values()) rotor.dispose(); // a helicopter's hang on its heads
      node.dispose();
      for (const m of materials.values()) m.dispose();
      blur?.dispose();
    },
  };
}
