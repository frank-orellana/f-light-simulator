// An RC aircraft's own parts, seen from on board, in a thin depth range of their own in front of the
// world. A drone's propellers pass a centimetre from the lens, and a model airplane's canopy and
// wing are as near its pilot's eye; with the near plane as close as that, the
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
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { COCKPIT_LAYER, OWN_NEAR } from './cameras';

/** A camera in the cockpit view (COCKPIT_LAYER), so also the goggles' and VR's eyes, whose near plane leaves out the aircraft's own parts. */
const cutsOwn = (camera: Camera | null) => !!camera && (camera.layerMask & COCKPIT_LAYER) !== 0 && camera.minZ > OWN_NEAR;

class OwnDepth extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'OwnDepth', 220, { OWN_DEPTH: false });
    this.registerForExtraEvents = true; // for hardBindForSubMesh
    this._enable(true);
  }
  override getClassName() { return 'OwnDepth'; }
  override prepareDefines(defines: Record<string, unknown>) { defines.OWN_DEPTH = true; }
  override getUniforms() { return { externalUniforms: ['ownNear'] }; }
  /** Every draw, as the materials are frozen and another camera (the radio's screen, the chase) may be next. */
  override hardBindForSubMesh(_ubo: UniformBuffer, scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
    subMesh.effect?.setFloat('ownNear', cutsOwn(scene.activeCamera) ? OWN_NEAR : 0);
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
const kept = new WeakSet<AbstractMesh>();
/** An RC aircraft's parts: in a depth range of their own, and not left out by the near plane before that (all of a whoop is nearer than it). */
export function drawOwnParts(meshes: readonly AbstractMesh[]) {
  drawInOwnDepth(meshes.map((m) => m.material));
  for (const mesh of meshes) {
    if (kept.has(mesh)) continue;
    kept.add(mesh);
    const inSight = mesh.isInFrustum.bind(mesh);
    mesh.isInFrustum = (planes) => {
      const camera = mesh.getScene().activeCamera, near = planes[0];
      if (!cutsOwn(camera)) return inSight(planes);
      const d = near.d;
      near.d += camera!.minZ - OWN_NEAR; // the first is the near plane, facing ahead
      const seen = inSight(planes);
      near.d = d;
      return seen;
    };
  }
}

/** For each material of an RC aircraft, best before its shaders are made. */
export function drawInOwnDepth(materials: Iterable<Material | null | undefined>) {
  for (const material of materials) {
    if (!material || done.has(material)) continue;
    done.add(material);
    new OwnDepth(material);
  }
}
