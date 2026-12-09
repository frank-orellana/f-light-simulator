// What every flight model reads about its surroundings: the ground and the air. One World per
// session, so every model (ours, a future JSBSim) flies over the same hills in the same wind.
// Solid things are the terrain and the map's structures: boxes such as a runway's pavement, a
// hangar or a building, which can be landed on and flown into.
import { heightAt, type FieldMap, type Structure, type SurfaceKind } from './map.ts';
import { normalize, setVec, type Vec3 } from './math.ts';

export interface Air { density: number; wind: Vec3 }

/** A point inside something solid: how deep, the shortest way out, and what it is made of. */
export interface Touch {
  /** Metres inside, along the normal; 0 or less: not touching. */
  depth: number;
  /** Way out (unit length): up on the ground or a roof, sideways against a wall. */
  normal: Vec3;
  surface: SurfaceKind;
}
export const touch = (): Touch => ({ depth: 0, normal: [0, 1, 0], surface: 'grass' });

export interface World {
  /** Height in metres of the highest solid top at x, z: terrain or a structure's roof. */
  heightAt(x: number, z: number): number;
  /** Fills `out` for the point p (world axes) and returns it. */
  touchAt(p: Vec3, out: Touch): Touch;
  /** Air at a point. Still air at sea level for now; gusts and thermals later. */
  air(position: Vec3, time: number): Air;
}

/** How a surface treats wheels: rolling and sideways friction coefficients. */
export const SURFACES: Record<SurfaceKind, { rolling: number; grip: number }> = {
  grass: { rolling: 0.04, grip: 0.8 },
  asphalt: { rolling: 0.02, grip: 0.9 },
  concrete: { rolling: 0.025, grip: 0.85 },
};

/**
 * A wheel rides up an edge no higher than this (m), like a kerb; deeper below a top, the
 * point has hit the side. Also how far a point may sink into a top before it counts as a side.
 */
export const KERB = 0.08;

const STILL: Air = { density: 1.225, wind: [0, 0, 0] };

/** Endless flat grass at height 0: for tests. */
export const FLAT_WORLD: World = {
  heightAt: () => 0,
  touchAt: (p, out) => {
    out.depth = -p[1];
    setVec(out.normal, 0, 1, 0);
    out.surface = 'grass';
    return out;
  },
  air: () => STILL,
};

/** Whether p is inside the structure: if so fills `out` with the nearest way out. */
export function insideStructure(s: Structure, p: Vec3, out: Touch): boolean {
  const { bottom = -1, heading = 0 } = s;
  const y = p[1];
  if (y >= s.top || y <= bottom) return false;
  const dx = p[0] - s.x, dz = p[2] - s.z;
  const cos = Math.cos(heading), sin = Math.sin(heading);
  const lx = dx * cos - dz * sin; // across the structure
  const lz = dx * sin + dz * cos; // along it
  const sideX = s.width / 2 - Math.abs(lx), sideZ = s.length / 2 - Math.abs(lz);
  if (sideX <= 0 || sideZ <= 0) return false;
  out.surface = s.surface;
  const top = s.top - y;
  // A kerb or a top just touched counts as the top, even when a side is nearer.
  if (top <= KERB || (top <= sideX && top <= sideZ && top <= y - bottom)) {
    out.depth = top;
    setVec(out.normal, 0, 1, 0);
  } else if (y - bottom <= sideX && y - bottom <= sideZ) {
    out.depth = y - bottom;
    setVec(out.normal, 0, -1, 0);
  } else if (sideX <= sideZ) {
    const sign = Math.sign(lx) || 1; // local x axis in world: (cos, 0, -sin)
    out.depth = sideX;
    setVec(out.normal, sign * cos, 0, -sign * sin);
  } else {
    const sign = Math.sign(lz) || 1; // local z axis in world: (sin, 0, cos)
    out.depth = sideZ;
    setVec(out.normal, sign * sin, 0, sign * cos);
  }
  return true;
}

/** A field map's terrain and structures, in still air. */
export function fieldWorld(map: FieldMap): World {
  const height = (x: number, z: number) => heightAt(map, x, z);
  const e = 0.5; // metres either side, for the slope
  const inside = touch();
  return {
    heightAt: (x, z) => {
      let h = height(x, z);
      for (const s of map.structures) {
        // A point just under the top, so only structures standing at x, z count.
        if (s.top > h && insideStructure(s, [x, s.top - 1e-6, z], inside)) h = s.top;
      }
      return h;
    },
    touchAt: (p, out) => {
      // Inside a structure: the nearest way out of the shallowest one. Structures stand on
      // the terrain, so they come first.
      out.depth = Infinity;
      for (const s of map.structures) {
        if (insideStructure(s, p, inside) && inside.depth < out.depth) {
          out.depth = inside.depth;
          setVec(out.normal, inside.normal[0], inside.normal[1], inside.normal[2]);
          out.surface = inside.surface;
        }
      }
      if (out.depth !== Infinity) return out;
      const x = p[0], z = p[2];
      const h = height(x, z);
      out.surface = 'grass';
      if (h <= p[1]) {
        out.depth = h - p[1];
        setVec(out.normal, 0, 1, 0);
        return out;
      }
      const dx = (height(x + e, z) - height(x - e, z)) / (2 * e);
      const dz = (height(x, z + e) - height(x, z - e)) / (2 * e);
      if (dx === 0 && dz === 0) setVec(out.normal, 0, 1, 0);
      else {
        const n = normalize([-dx, 1, -dz]);
        setVec(out.normal, n[0], n[1], n[2]);
      }
      out.depth = (h - p[1]) * out.normal[1]; // vertical depth, measured along the normal
      return out;
    },
    air: () => STILL,
  };
}
