// What every flight model reads about its surroundings: the ground and the air. One World per
// session, so every model (ours, a future JSBSim) flies over the same hills in the same wind.
import { heightAt, type FieldMap } from './map.ts';
import { normalize, type Vec3 } from './math.ts';

export interface Air { density: number; wind: Vec3 }

export interface World {
  /** Ground height in metres. */
  heightAt(x: number, z: number): number;
  /** Ground's up direction (unit length). */
  normalAt(x: number, z: number): Vec3;
  /** Air at a point. Still air at sea level for now; gusts and thermals later. */
  air(position: Vec3, time: number): Air;
}

const STILL: Air = { density: 1.225, wind: [0, 0, 0] };
const UP: Vec3 = [0, 1, 0];

/** Endless flat ground at height 0: for tests. */
export const FLAT_WORLD: World = { heightAt: () => 0, normalAt: () => UP, air: () => STILL };

/** A field map's terrain, in still air. */
export function fieldWorld(map: FieldMap): World {
  const height = (x: number, z: number) => heightAt(map, x, z);
  const e = 0.5; // metres either side, for the slope
  return {
    heightAt: height,
    normalAt: (x, z) => {
      const dx = (height(x + e, z) - height(x - e, z)) / (2 * e);
      const dz = (height(x, z + e) - height(x, z - e)) / (2 * e);
      return dx === 0 && dz === 0 ? UP : normalize([-dx, 1, -dz]);
    },
    air: () => STILL,
  };
}
