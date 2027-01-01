// The scene's light: the sky all round, and the noon sun for the map's latitude and season
// (core sun.ts), which casts the shadows the graphics settings ask for:
// - aircraft: one shadow map around the aircraft only, so it is sharp however high it flies;
// - all: the same, and the scenery's, drawn once and kept (sceneryShade.ts). They need WebGL 2.
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { FieldMap } from '@f-light/core/map';
import type { Season, ShadowDetail } from '@f-light/core/settings';
import { sunOver } from '@f-light/core/sun';
import { createAircraftShade } from './aircraftShade';
import { createSceneryShade, DepthShadow, type Casters, giveNoMap } from './sceneryShade';

/**
 * The aircraft's shadow map: the light sits this far before the aircraft (metres, towards
 * the sun) and sees this far past it, so the shadow reaches the ground from up to about a
 * kilometre high.
 */
const BEFORE = 50;
const REACH = 2000;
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

  // Always in the aircraft's shadow map, never drawn. What Babylon readies while nothing casts is built without shadows, and
  // once more when something does: with no aircraft yet, half a second of shaders in Firefox made twice.
  const nobody = new Mesh('nobody', scene);
  nobody.setEnabled(false);
  scene.removeMesh(nobody);

  let detail: ShadowDetail = 'off', sharper = false;
  let generator: DepthShadow | undefined;
  let shade: ReturnType<typeof createSceneryShade> | undefined;
  let listed: readonly AbstractMesh[] | undefined;
  const near = createAircraftShade(scene), plane = new Vector3();
  scene.onAfterActiveMeshesEvaluationObservable.add(() => {
    if (!generator) return;
    // Babylon left out those it does not draw yet: still at the map's middle, the shadow map would reach from there to the aircraft, too coarse to show it.
    for (const mesh of listed ?? []) mesh.computeWorldMatrix();
    generator.wanted = near.update(plane, sun.direction);
  });

  // Its shadow map gone, what was drawn with it still is, by the shader it had, until the one without is made: lit, and
  // with no map, or that shader reads whatever picture another material left in the map's place, a WebGL error.
  const bind = sun.transferTexturesToEffect.bind(sun);
  sun.transferTexturesToEffect = (effect, index) => {
    if (!generator) {
      giveNoMap(effect, `shadowTexture${index}`);
      sun._uniformBuffer.updateFloat4('shadowsInfo', 1, 1, 1, 0, index); // as dark as in the light
    }
    return bind(effect, index);
  };

  function makeGenerator(next: ShadowDetail) {
    generator?.dispose();
    generator = undefined;
    shade?.dispose();
    shade = undefined;
    if (next !== 'off') {
      generator = new DepthShadow(sharper ? 2048 : 1024, sun);
      generator.getShadowMap()!.renderList = [nobody];
      generator.bias = 0.00005; // the aircraft casts and nothing it shades casts: no acne to hide
      if (next === 'all' && !scene.getEngine().isWebGPU && scene.getEngine().version > 1) shade = createSceneryShade(scene, sun, sharper);
    }
    listed = undefined;
    near.restore();
    // Frozen materials (most) would not notice the shadows come or go.
    for (const material of scene.materials) material.markDirty(true);
  }

  return {
    /** Puts the sun where it is over this map, in this season. */
    place(map: FieldMap, season: Season) {
      const [x, y, z] = sunOver(map, season);
      sun.direction.set(-x, -y, -z);
    },
    /**
     * Each frame, once the scenery near the eye is shown: the shadows asked for (sharp: from
     * larger maps near the eye, on Ultra), of the
     * aircraft's meshes (a new list when they change), with the aircraft at this place, and of
     * the scenery round the eye (see sceneryShade.ts) on this ground, its large map in parts or at once.
     */
    update(
      next: ShadowDetail, sharp: boolean, aircraft: readonly AbstractMesh[], at: Vector3,
      scenery: { casters(): Casters; version: number } | undefined, eye: Vector3, ground: (x: number, z: number) => number, inParts = false,
    ) {
      if (next !== detail || sharp !== sharper) {
        detail = next;
        sharper = sharp;
        makeGenerator(next);
      }
      if (!generator) return;
      if (listed !== aircraft) {
        generator.getShadowMap()!.renderList = [nobody, ...aircraft];
        listed = aircraft;
        generator.fitAgain();
      }
      plane.copyFrom(at);
      // Where the aircraft is: the shadow map covers all in its list, and from the map's middle to the aircraft it is too coarse to show one.
      nobody.position.copyFrom(at);
      nobody.computeWorldMatrix(true);
      const towards = sun.direction; // no new vector each frame
      sun.position.set(at.x - towards.x * BEFORE, at.y - towards.y * BEFORE, at.z - towards.z * BEFORE);
      if (scenery) shade?.update(scenery.casters, scenery.version, eye, ground, inParts);
    },
  };
}
