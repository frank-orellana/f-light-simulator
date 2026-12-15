// The scenery's own shadows (trees, houses), drawn once and kept: the scenery stands still and
// so does the sun, so a picture of how deep the sunlight reaches (a shadow map) round the
// camera stays true until the camera has moved on, or the scenery or the sun changes. Drawn
// anew every frame, these shadows took a third of the frame on the High preset. The
// aircraft's shadow, the one that moves, has its own small map every frame (sun.ts).
// Nothing is made beforehand and nothing is known of what casts: whatever trees and scenery
// the field has are drawn, so new kinds need nothing here. What changes the casters must say
// so (the version given to update).
// A material shows these shadows once given to receiveShade, on meshes that receive shadows.
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';

/**
 * The map covers this far round its middle, m, and is this many pixels wide (a pixel is 24 cm).
 * Farther, the shadows are a few pixels wide and the aerial photo already shows them.
 */
const REACH = 500;
const SIZE = 4096;
/** Drawn anew once the camera is this far from its middle, m; the shadows fade out over as much at its edge. */
const STEP = 100;
/**
 * Looked up this far off the surface, in pixels: about what the soft edges span. Nearer, walls
 * the sun grazes would shade themselves in stripes.
 */
const OFF = 1.85;
/** Scenery this far above or below the ground at the middle still casts, m. */
const HEIGHT = 400;

interface Shade {
  map: RenderTargetTexture;
  size: number;
  /** From the world to the map's clip space, as it was last drawn; not drawn yet: undefined. */
  matrix: Matrix | undefined;
}
/** Each scene's, while it has one. */
const shades = new WeakMap<Scene, Shade>();

/** Multiplies the scenery's shade into the sun's other shadow (the aircraft's). */
class ReceiveShade extends MaterialPluginBase {
  private readonly relative = new Matrix();

  constructor(material: StandardMaterial) {
    super(material, 'SceneryShade', 230, { SCENERY_SHADE: false });
    this.registerForExtraEvents = true; // for hardBindForSubMesh
    this._enable(true);
  }

  override getClassName() { return 'SceneryShade'; }
  override prepareDefines(defines: Record<string, unknown>, scene: Scene, mesh: AbstractMesh) {
    defines.SCENERY_SHADE = shades.has(scene) && mesh.receiveShadows;
  }
  override getSamplers(samplers: string[]) { samplers.push('shadeMap'); }
  override getUniforms() {
    return {
      ubo: [{ name: 'shadeMatrix', size: 16, type: 'mat4' }, { name: 'shadeSize', size: 2, type: 'vec2' }],
      fragment: `#ifdef SCENERY_SHADE
uniform mat4 shadeMatrix;
uniform vec2 shadeSize;
#endif`,
    };
  }
  // Hard: for frozen materials too, as the matrix follows the floating origin.
  override hardBindForSubMesh(ubo: UniformBuffer, scene: Scene, _engine: Engine, subMesh: SubMesh) {
    const shade = shades.get(scene);
    if (!shade) {
      // Just gone: until its new shader is ready, the old one is still drawn with.
      ubo.updateFloat2('shadeSize', 0, 0);
      subMesh.effect?.setDepthStencilTexture('shadeMap', null);
      return;
    }
    // Shader positions are relative to the floating origin (scene.ts).
    const { x, y, z } = scene.floatingOriginOffset;
    Matrix.TranslationToRef(x, y, z, this.relative);
    if (shade.matrix) this.relative.multiplyToRef(shade.matrix, this.relative);
    ubo.updateMatrix('shadeMatrix', this.relative);
    ubo.updateFloat2('shadeSize', shade.matrix ? shade.size : 0, 1 / shade.size);
    subMesh.effect?.setDepthStencilTexture('shadeMap', shade.map);
  }
  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef SCENERY_SHADE
uniform highp sampler2DShadow shadeMap;
#endif`,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
  float sceneryShade = 1.0;
#if defined(SCENERY_SHADE) && defined(SHADOWS)
  if (shadeSize.x > 0.0) {
    vec4 at = shadeMatrix * vec4(vPositionW + normalW * ${(OFF * 2 * REACH).toFixed(1)} * shadeSize.y, 1.0);
    float edge = max(abs(at.x), abs(at.y));
    if (edge < 1.0) {
      sceneryShade = computeShadowWithPCF3(at, 0.5, shadeMap, shadeSize, 0.0, 0.0);
      sceneryShade = mix(sceneryShade, 1.0, smoothstep(${(1 - STEP / REACH).toFixed(3)}, 1.0, edge));
    }
  }
#endif`,
      // Only the sun has a shadow map of its own, always read by this function (sun.ts).
      '!shadow=computeShadowWithPCF3\\(': 'shadow=sceneryShade*computeShadowWithPCF3(',
    };
  }
}

/** Shows the scenery's shadows on this material. Call before it is first drawn. */
export function receiveShade(material: StandardMaterial) {
  new ReceiveShade(material);
}

/** The scenery's shadows from this sun, until disposed of. Mark materials dirty after either. */
export function createSceneryShade(scene: Scene, sun: DirectionalLight) {
  const size = Math.min(SIZE, scene.getEngine().getCaps().maxRenderTextureSize);
  const pixel = (2 * REACH) / size;
  // A light that lights nothing, to draw the map from.
  const light = new DirectionalLight('sceneryShade', Vector3.Down(), scene);
  light.setEnabled(false);
  light.shadowFrustumSize = 2 * REACH;
  light.shadowMinZ = 0;
  light.shadowMaxZ = 2 * (REACH + HEIGHT);
  const generator = new ShadowGenerator(size, light, true);
  generator.usePercentageCloserFiltering = true;
  generator.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  generator.bias = 0.0001; // the rest is OFF's
  const map = generator.getShadowMap()! as RenderTargetTexture;
  map.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  const shade: Shade = { map, size, matrix: undefined };
  map.onAfterRenderObservable.add(() => { shade.matrix = generator.getTransformMatrix().clone(); });
  shades.set(scene, shade);

  const middle = new Vector3(Infinity, 0, 0), view = new Matrix(), seen = new Vector3();
  let drawn: { casters?: readonly AbstractMesh[]; version?: number } = {};
  return {
    /**
     * Each frame, after the scenery near the eye is shown: draws the map again if it must.
     * version: another number whenever the casters, or which of them are shown, change.
     */
    update(casters: readonly AbstractMesh[], version: number, eye: Vector3, ground: (x: number, z: number) => number) {
      const moved = Math.hypot(eye.x - middle.x, eye.z - middle.z) > STEP;
      if (!moved && drawn.casters === casters && drawn.version === version && light.direction.equals(sun.direction)) return;
      // The middle to a whole pixel, so the shadows' edges stay where they were.
      const at = new Vector3(eye.x, ground(eye.x, eye.z), eye.z);
      Matrix.LookAtLHToRef(Vector3.Zero(), sun.direction, Vector3.Up(), view);
      Vector3.TransformCoordinatesToRef(at, view, seen);
      const { x, y } = seen;
      map.renderList = casters.filter((mesh) => {
        if (!mesh.isEnabled()) return false;
        const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
        Vector3.TransformCoordinatesToRef(centerWorld, view, seen);
        return Math.abs(seen.x - x) < REACH + radiusWorld && Math.abs(seen.y - y) < REACH + radiusWorld;
      });
      if (!map.isReadyForRendering()) return; // pictures or shaders still loading: the next frame
      Vector3.TransformCoordinatesToRef(at, view, seen);
      seen.set(Math.round(x / pixel) * pixel, Math.round(y / pixel) * pixel, seen.z - REACH - HEIGHT);
      Vector3.TransformCoordinatesToRef(seen, view.invert(), light.position);
      light.direction.copyFrom(sun.direction);
      middle.copyFrom(at);
      drawn = { casters, version };
      map.resetRefreshCounter();
      if (!scene.customRenderTargets.includes(map)) scene.customRenderTargets.unshift(map);
    },
    dispose() {
      shades.delete(scene);
      const i = scene.customRenderTargets.indexOf(map);
      if (i >= 0) scene.customRenderTargets.splice(i, 1);
      generator.dispose();
      light.dispose();
    },
  };
}
