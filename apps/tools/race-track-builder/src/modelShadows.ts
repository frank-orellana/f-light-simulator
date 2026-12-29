// The model editor's shadows, drawn as the game's scenery has them (apps/web/src/render/sceneryShade.ts): one map
// of how deep the sunlight reaches, filtered alike, drawn once and kept until the model changes. The game's
// covers 600 m; this one only the model, so its edges are sharper than on a map.
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { Bounds } from '@f-light/core/model/solids';
import { sunAt } from '@f-light/core/sun';

/** How high the sun is (its sine): over the National Mall at 10, its map's hour, in October: 35°. In summer it is 60°. */
const HEIGHT = sunAt(38.89, 'autumn', 10)[1];
/** Where it comes from: the model's right and a little ahead, so its front is lit and the shadow falls clear of it. A map turns models any way. */
const SIDE = [0.96, 0.28] as const;
const across = Math.sqrt(1 - HEIGHT * HEIGHT);
/** The way the light goes. */
export const LOW_SUN = new Vector3(-SIDE[0] * across, -HEIGHT, -SIDE[1] * across);
const SIZE = 4096;

/** Shadows from this light on the models and a ground under them. */
export function createModelShadows(scene: Scene, sun: DirectionalLight) {
  const ground = MeshBuilder.CreateGround('ground', { width: 1, height: 1 }, scene);
  const look = new StandardMaterial('ground', scene);
  look.diffuseColor = new Color3(0.26, 0.29, 0.24);
  look.specularColor = Color3.Black();
  look.zOffset = 2; // under the grid's lines and a model's lowest faces
  ground.material = look;
  ground.isPickable = false;
  ground.receiveShadows = true;
  ground.setEnabled(false);
  let generator: ShadowGenerator | undefined;

  function hide() {
    generator?.dispose();
    generator = undefined;
    ground.setEnabled(false);
  }
  return {
    hide,
    /** Draws the shadows of these meshes, in these bounds, on each other and on the ground at this height. */
    show(casters: Mesh[], { min, max }: Bounds, level: number) {
      const middle = new Vector3(...min).add(new Vector3(...max)).scale(0.5);
      const radius = Math.max(0.05, Vector3.Distance(new Vector3(...min), middle));
      const pixel = (2 * radius) / SIZE, deep = radius * 2 + (middle.y + radius - level) / HEIGHT;
      sun.shadowFrustumSize = 2 * radius;
      sun.shadowMinZ = 0;
      sun.shadowMaxZ = deep;
      sun.position = middle.subtract(LOW_SUN.scale(radius));
      if (!generator) {
        generator = new ShadowGenerator(SIZE, sun);
        generator.usePercentageCloserFiltering = true;
        generator.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
        generator.getShadowMap()!.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      }
      // Off the surface by about what the soft edges span: else faces the sun grazes shade themselves in stripes.
      generator.bias = (4 * pixel) / deep;
      generator.normalBias = 0.5 * pixel;
      const map = generator.getShadowMap()!;
      map.renderList = casters;
      map.resetRefreshCounter();
      for (const mesh of casters) mesh.receiveShadows = true;
      ground.position.set(middle.x, level, middle.z);
      ground.scaling.setAll(Math.max(24, radius * 12));
      ground.setEnabled(true);
    },
  };
}
