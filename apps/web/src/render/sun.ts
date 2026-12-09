// The scene's light: the sky all round, and the noon sun for the map's latitude and season
// (core sun.ts), which casts the shadows.
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { FieldMap } from '@f-light/core/map';
import type { Season } from '@f-light/core/settings';
import { DEFAULT_LATITUDE, noonSun } from '@f-light/core/sun';

export function createSun(scene: Scene) {
  // Light from the whole sky: faces turned away from the sun are not black.
  const sky = new HemisphericLight('sky', Vector3.Up(), scene);
  sky.intensity = 0.42;
  sky.groundColor = new Color3(0.5, 0.5, 0.47); // light thrown back up by the ground
  // Flat ground under a high summer sun about as bright as before there was a sun.
  const sun = new DirectionalLight('sun', Vector3.Down(), scene);
  sun.intensity = 0.62;
  sun.diffuse = new Color3(1, 0.97, 0.92);
  return {
    sun,
    /** Puts the sun where it is at noon on this map, in this season. */
    place(map: FieldMap, season: Season) {
      const [x, y, z] = noonSun(map.origin?.lat ?? DEFAULT_LATITUDE, season);
      sun.direction.set(-x, -y, -z);
    },
  };
}
