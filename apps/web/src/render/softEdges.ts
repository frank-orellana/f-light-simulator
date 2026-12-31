// Cut-out leaves, and the farthest trees' fade, smoothed by the antialiasing that is there (alpha to
// coverage) rather than cut pixel by pixel. Cut, distant trees flicker as the view turns, and the fade's
// dots, fixed to the screen, differ between the eyes. The player's choice (GraphicsSettings.steadyTrees):
// in a headset only unless changed, as it costs some 5-7% of the fps in the woods on phones
// (docs/PERFORMANCE.md, "Distant trees that flicker"). A headset has them on far trees only (SOFT_FROM). Only in a picture that is antialiased: without, leaves grow instead.
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { SteadyTrees } from '@f-light/core/settings';
import { redraw } from './aircraftShade';

/** Babylon's own, which its types leave out. */
interface Engine { _gl?: WebGL2RenderingContext; _currentRenderTarget: unknown }
const engineOf = (scene: Scene) => scene.getEngine() as unknown as Engine;

/** The choice, and whether the canvas is antialiased: its attributes, asked each frame, would be garbage. */
const chosen = new WeakMap<Scene, { when: SteadyTrees; antialiased: boolean }>();
/** Followed by the next picture drawn: may be called every frame. */
export function setSteadyTrees(scene: Scene, when: SteadyTrees) {
  const now = chosen.get(scene);
  if (now) now.when = when;
  else chosen.set(scene, { when, antialiased: !!engineOf(scene)._gl?.getContextAttributes()?.antialias });
}

/**
 * In a headset only what is drawn past this has them, m (Frank, 2026-12-31): nearly all they cost is on the near trees, and what flickers
 * is the far ones. By material, as coverage is on or off for a whole draw: a level of detail that reaches past it has them all over.
 */
export const SOFT_FROM = 400;

/**
 * Whether the picture being drawn has them, on what reaches past SOFT_FROM (far) or not: a headset's, or the screen's own, not the radio's or a mirror's. A headset's is taken to be
 * antialiased: both eyes in one pass are (multiview.ts). Each eye by itself is not in the Quest's browser, which says it is; it draws in one pass.
 */
export function softEdges(scene: Scene, far: boolean): boolean {
  const choice = chosen.get(scene), camera = scene.activeCamera;
  if (!choice || choice.when === 'off') return false;
  if ((camera?.rigParent ?? camera)?.getClassName() === 'WebXRCamera') return far;
  return choice.when === 'always' && choice.antialiased && !engineOf(scene)._currentRenderTarget;
}

/** Sets a define as the picture being drawn needs it: the shader is chosen again when that changes. */
export function defineSoft(defines: Record<string, unknown>, name: string, on: boolean) {
  if (defines[name] === on) return;
  defines[name] = on;
  (defines as unknown as { markAsUnprocessed(): void }).markAsUnprocessed();
}

/**
 * Freezes a material whose TREE_SOFT is soft(), set by defineSoft, so that Babylon does not go through all it is made of at each draw. It looks again
 * where edges are soft in one picture and not in the next, and once a light, a shadow or a plugin changes it; not for a new colour.
 */
export function freezeSoft(material: Material, soft: () => boolean) {
  const ready = material.isReadyForSubMesh.bind(material);
  material.isReadyForSubMesh = (mesh, subMesh, useInstances) => {
    const defines = subMesh.materialDefines as unknown as { isDirty: boolean; TREE_SOFT: boolean } | null;
    if (defines && (defines.isDirty || defines.TREE_SOFT !== soft())) redraw(mesh);
    return ready(mesh, subMesh, useInstances);
  };
  material.freeze();
}

/** Draws the material by its alpha as coverage where its edges are soft: its shader must write it. */
export function coverByAlpha(material: Material, soft: () => boolean) {
  const gl = engineOf(material.getScene())._gl;
  if (!gl) return; // tests
  let on = false;
  material.onBindObservable.add(() => {
    if (on || !soft()) return;
    on = true;
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.colorMask(true, true, true, false); // or the picture is see-through there
  });
  material.onUnBindObservable.add(() => {
    if (!on) return;
    on = false;
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.colorMask(true, true, true, true);
  });
}
