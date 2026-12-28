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
/** The aircraft's own parts in each scene, and whether the camera's near plane is kept from leaving them out. */
const own = new WeakMap<Scene, { parts: readonly AbstractMesh[]; whole: boolean }>();
/**
 * The parts of the RC aircraft flown (none for another aircraft): in a depth range of their own, and not left out
 * by the near plane before that (all of a whoop is nearer than it). A flag of Babylon's, set as the cameras change,
 * and no isInFrustum of each part's own: that made the loop over all the scene's meshes slower, in every view
 * (Quest 3: 1 % of the frames missed instead of 0.3 %).
 */
export function drawOwnParts(scene: Scene, parts: readonly AbstractMesh[]) {
  drawInOwnDepth(parts.map((m) => m.material));
  const known = own.get(scene);
  if (known) {
    known.parts = parts;
    for (const mesh of parts) mesh.alwaysSelectAsActiveMesh = known.whole;
    return;
  }
  const state = { parts, whole: false };
  own.set(scene, state);
  scene.onBeforeActiveMeshesEvaluationObservable.add(() => {
    const whole = cutsOwn(scene.activeCamera);
    if (whole === state.whole) return;
    state.whole = whole;
    for (const mesh of state.parts) mesh.alwaysSelectAsActiveMesh = whole;
  });
}

/** For each material of an RC aircraft, best before its shaders are made. */
export function drawInOwnDepth(materials: Iterable<Material | null | undefined>) {
  for (const material of materials) {
    if (!material || done.has(material)) continue;
    done.add(material);
    new OwnDepth(material);
  }
}
