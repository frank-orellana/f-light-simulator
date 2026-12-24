// The real remotes in VR: the stick or trigger a lesson asks for glows on the model in the hand,
// and on the copy of it on the card (xrRemotePicture.ts), in the blue of the card's drawings. The parts are found by the names
// every model of the WebXR input profiles gives them; a model without the part (the Menu
// button, a generic remote) just does not glow.
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { VrRemoteCue } from './xrPanels';

const PART: Partial<Record<VrRemoteCue['input'], string>> = {
  x: 'xr_standard_thumbstick_pressed_value', y: 'xr_standard_thumbstick_pressed_value', trigger: 'xr_standard_trigger_pressed_value',
};
export interface RemoteModel { hand: string; root: AbstractMesh }

/** What model draws of the part input moves; a copy's names have the original's at their end. */
export function remotePart(model: AbstractMesh, input: VrRemoteCue['input']): AbstractMesh[] {
  const name = PART[input];
  const part = name && model.getDescendants(false, (node) => node.name.endsWith(name))[0];
  return part ? part.getChildMeshes(false) : [];
}

const BLUE = Color3.FromHexString('#38BDF8');
/** Glows brighter and dimmer once in this long, ms. */
const PULSE = 1100;

export function createRemoteGlow(scene: Scene) {
  const material = new StandardMaterial('vr-remote-glow', scene);
  material.diffuseColor = BLUE.scale(0.4);
  material.specularColor = Color3.Black();
  /** The parts glowing, and what they wore. */
  const lit = new Map<AbstractMesh, Material | null>();
  const asked = new Set<AbstractMesh>();

  return {
    /** Each frame: the parts of models that cues ask for glow, the others do not. */
    update(models: readonly RemoteModel[], cues: readonly VrRemoteCue[]) {
      asked.clear();
      for (const { hand, input } of cues) {
        for (const model of models) if (model.hand === hand) for (const mesh of remotePart(model.root, input)) asked.add(mesh);
      }
      for (const [mesh, own] of lit) {
        if (asked.has(mesh)) continue;
        if (!mesh.isDisposed()) mesh.material = own;
        lit.delete(mesh);
      }
      for (const mesh of asked) {
        if (lit.has(mesh)) continue;
        lit.set(mesh, mesh.material);
        mesh.material = material;
      }
      if (lit.size) BLUE.scaleToRef(0.65 + 0.35 * Math.sin((performance.now() / PULSE) * 2 * Math.PI), material.emissiveColor);
    },
    dispose() {
      for (const [mesh, own] of lit) if (!mesh.isDisposed()) mesh.material = own;
      lit.clear();
      material.dispose();
    },
  };
}
