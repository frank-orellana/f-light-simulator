// The scene's light: the sky all round, and the noon sun for the map's latitude and season
// (core sun.ts), which casts the shadows the graphics settings ask for:
// - aircraft: one shadow map around the aircraft only, so it is sharp however high it flies;
// - all: cascades (sharp near the camera, coarser far away) for the scenery and the aircraft.
//   They need WebGL 2; without it, the aircraft's only.
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Frustum } from '@babylonjs/core/Maths/math.frustum';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { FieldMap } from '@f-light/core/map';
import type { Season, ShadowDetail } from '@f-light/core/settings';
import { DEFAULT_LATITUDE, noonSun } from '@f-light/core/sun';

/**
 * The aircraft's shadow map: the light sits this far before the aircraft (metres, towards
 * the sun) and sees this far past it, so the shadow reaches the ground from up to about a
 * kilometre high.
 */
const BEFORE = 50;
const REACH = 2000;
/** How far from the camera the scenery's shadows are drawn, in metres. */
const SCENERY_SHADOWS = 2500;
/**
 * Trees and houses cast into this many of the cascades, the nearest (out to some 400 m):
 * farther, their shadows are a few pixels wide (a house's two texels of the last cascade's
 * map) and the aerial photo already shows them. See docs/TREES.md.
 */
const NEAR_CASCADES = 3;

/**
 * Each cascade draws only the casters whose bounds reach into it, seen from the sun: Babylon
 * draws every caster into every cascade (4 × the scenery). Only the sides are tested: the
 * cascade's near plane may lie past a caster that still shades it (depthClamp).
 */
function onlyInCascade(csm: CascadedShadowGenerator, nearOnly: ReadonlySet<AbstractMesh>) {
  const planes = Frustum.GetPlanes(Matrix.Identity());
  const lists: AbstractMesh[][] = [];
  csm.getShadowMap()!.getCustomRenderList = (layer, all, length) => {
    if (!all) return null;
    Frustum.GetPlanesToRef(csm.getCascadeTransformMatrix(layer)!, planes);
    const list = lists[layer] ??= [];
    list.length = 0;
    for (let i = 0; i < length; i++) {
      if (!all[i].isEnabled() || (layer >= NEAR_CASCADES && nearOnly.has(all[i]))) continue;
      const { centerWorld, radiusWorld } = all[i].getBoundingInfo().boundingSphere;
      let inside = true;
      for (let p = 2; p < 6 && inside; p++) inside = planes[p].dotCoordinate(centerWorld) > -radiusWorld;
      if (inside) list.push(all[i]);
    }
    return list;
  };
}

export function createSun(scene: Scene) {
  // Light from the whole sky: faces turned away from the sun are not black.
  const sky = new HemisphericLight('sky', Vector3.Up(), scene);
  sky.intensity = 0.42;
  sky.groundColor = new Color3(0.5, 0.5, 0.47); // light thrown back up by the ground
  // Flat ground under a high summer sun about as bright as before there was a sun.
  const sun = new DirectionalLight('sun', Vector3.Down(), scene);
  sun.intensity = 0.62;
  sun.diffuse = new Color3(1, 0.97, 0.92);
  sun.shadowMinZ = 0;
  sun.shadowMaxZ = BEFORE + REACH;

  let detail: ShadowDetail = 'off';
  let generator: ShadowGenerator | undefined;
  let cascaded = false;
  let listed: { aircraft?: readonly AbstractMesh[]; scenery?: readonly AbstractMesh[]; count?: number } = {};
  const near = new Set<AbstractMesh>(); // casters in the near cascades only

  function makeGenerator(next: ShadowDetail) {
    generator?.dispose();
    generator = undefined;
    cascaded = next === 'all' && CascadedShadowGenerator.IsSupported;
    if (cascaded) {
      const csm = new CascadedShadowGenerator(2048, sun, true);
      csm.shadowMaxZ = SCENERY_SHADOWS;
      csm.lambda = 0.85; // most of the detail near the camera
      csm.stabilizeCascades = true; // no shimmer as the camera moves
      csm.depthClamp = true;
      csm.bias = 0.004;
      csm.normalBias = 0.03;
      onlyInCascade(csm, near);
      generator = csm;
    } else if (next !== 'off') {
      generator = new ShadowGenerator(1024, sun, true);
      generator.bias = 0.00005; // the aircraft casts and nothing it shades casts: no acne to hide
    }
    if (generator) {
      generator.usePercentageCloserFiltering = true; // soft edges
      generator.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    }
    listed = {};
    // Frozen materials (most) would not notice the shadows come or go.
    for (const material of scene.materials) material.markDirty(true);
  }

  return {
    sun,
    /** Puts the sun where it is at noon on this map, in this season. */
    place(map: FieldMap, season: Season) {
      const [x, y, z] = noonSun(map.origin?.lat ?? DEFAULT_LATITUDE, season);
      sun.direction.set(-x, -y, -z);
    },
    /**
     * Each frame: the shadows asked for, of the aircraft's meshes (a new list when they
     * change) and the scenery's (a list that only grows, with those that cast only near the camera), with the
     * aircraft at this place.
     */
    update(
      next: ShadowDetail, aircraft: readonly AbstractMesh[], scenery: readonly AbstractMesh[],
      nearCasters: readonly AbstractMesh[], at: Vector3,
    ) {
      if (next !== detail) {
        detail = next;
        makeGenerator(next);
      }
      if (!generator) return;
      if (listed.aircraft !== aircraft || listed.scenery !== scenery || listed.count !== scenery.length) {
        generator.getShadowMap()!.renderList = cascaded ? [...aircraft, ...scenery] : [...aircraft];
        listed = { aircraft, scenery, count: scenery.length };
        near.clear();
        for (const mesh of nearCasters) near.add(mesh);
      }
      if (!cascaded) sun.position.copyFrom(at).subtractInPlace(sun.direction.scale(BEFORE));
    },
  };
}
