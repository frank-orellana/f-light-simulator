// A drone's own parts, seen by its FPV camera, in a thin depth range of their own in front of the
// world. The propellers pass a centimetre from the lens; with the near plane as close as that, the
// depth buffer has no steps left past a few kilometres and far hills show through nearer ones. So
// the camera's near plane keeps to what the world needs (cameras.ts), and here the parts between the
// lens and that plane are drawn all the same: their depth runs from OWN_NEAR on, squeezed into the
// first hundredth of the range, where nothing of the world is but what touches the camera.
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Scene } from '@babylonjs/core/scene';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { COCKPIT_LAYER, OWN_NEAR } from './cameras';

class OwnDepth extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'OwnDepth', 220, { OWN_DEPTH: false });
    this.registerForExtraEvents = true; // for hardBindForSubMesh
    this._enable(true);
  }
  override getClassName() { return 'OwnDepth'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.OWN_DEPTH = true; }
  override getUniforms() { return { externalUniforms: ['ownNear'] }; }
  /** For cameras in the cockpit view (COCKPIT_LAYER), so also the goggles' and VR's eyes. Every draw, as the materials are frozen and another camera (the radio's screen, the chase) may be next. */
  override hardBindForSubMesh(_ubo: UniformBuffer, scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
    const camera = scene.activeCamera;
    const own = !!camera && (camera.layerMask & COCKPIT_LAYER) !== 0 && camera.minZ > OWN_NEAR;
    subMesh.effect?.setFloat('ownNear', own ? OWN_NEAR : 0);
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    return {
      CUSTOM_VERTEX_DEFINITIONS: `
#ifdef OWN_DEPTH
uniform float ownNear;
#endif`,
      // w is the distance ahead of the lens: -w is the near side of the range.
      CUSTOM_VERTEX_MAIN_END: `
#ifdef OWN_DEPTH
  if (ownNear > 0.0) gl_Position.z = 0.02 * (gl_Position.w - ownNear) - gl_Position.w;
#endif`,
    };
  }
}

const done = new WeakSet<Material>();
/** For each material of a drone with an FPV camera, best before its shaders are made. */
export function drawInOwnDepth(materials: Iterable<Material | null | undefined>) {
  for (const material of materials) {
    if (!material || done.has(material)) continue;
    done.add(material);
    new OwnDepth(material);
  }
}
