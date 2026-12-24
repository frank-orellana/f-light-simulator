// What a gate or object stands on in the track builder: the ground, and every deck, road and
// roof. Which heights there are at a spot, and how a thing follows its surface as it is moved.
import { takeAway } from '../buildings.ts';
import { heightAt, type FieldMap } from '../map.ts';
import { cross, normalize, type Vec3 } from '../math.ts';
import { levelsAt, objectBoxes, type MapObjects, type ObjectBox } from '../props.ts';
import { anglesOf } from '../turn.ts';
import { topAt } from '../world.ts';

/** A thing this near a surface, m, stands on it. */
export const STANDING = 0.05;
/** Moved along, a thing is taken this far at a time, m... */
const STEP = 0.25;
/** ...and climbs onto what is at most this much higher, m: a road's edge, a 45° ramp; not a wall. */
const CLIMB = 0.35;
/** The slope is measured over this far to each side, m. */
const REACH = 0.4;
/** Flatter than this, rad, is level: an upright thing there has not been laid on a slope. */
const LEVEL = 0.5 * Math.PI / 180;

export interface Tilt { pitch: number; roll: number }

export interface Surfaces {
  /** The heights a thing at x, z can stand on, lowest first; the first is the ground. */
  levels(x: number, z: number): number[];
  /**
   * The height at x, z of the surface that a thing at `from` stands on, followed all the way there:
   * up a ramp, over a bump, down off a deck's side. undefined: it stands on nothing.
   */
  follow(from: Vec3, x: number, z: number): number | undefined;
  /** The pitch and roll that lay a thing with this heading flat on the surface it stands on. */
  tiltAt(at: Vec3, heading: number): Tilt;
}

/**
 * The surfaces of a map: with its terrain, and its own structures (a hangar's roof). scenery:
 * the objects and roads on it. except: the ids of the objects being placed, which cannot stand
 * on themselves.
 */
export function surfacesOf(map: FieldMap, scenery: MapObjects | undefined, except: readonly string[] = []): Surfaces {
  const all: ObjectBox[] = scenery
    ? objectBoxes({ ...scenery, objects: scenery.objects.filter((o) => !except.includes(o.id)) }) : [];
  const sized = all.map((box) => ({ box, r: Math.hypot(box.width, box.length, box.top - box.bottom) / 2 }));
  /** The boxes that may be within reach of a stretch from a to b. */
  const near = (ax: number, az: number, bx: number, bz: number) => sized.filter(({ box, r }) =>
    box.x + r > Math.min(ax, bx) && box.x - r < Math.max(ax, bx) && box.z + r > Math.min(az, bz) && box.z - r < Math.max(az, bz))
    .map(({ box }) => box);
  const own = takeAway(map.structures, scenery?.removed).filter((s) => !s.removed);
  const levelsOf = (boxes: readonly ObjectBox[], x: number, z: number) => {
    const ground = heightAt(map, x, z);
    const here = [...boxes];
    // A pitched roof has no one top: a flat box as high as it is here.
    for (const s of own) {
      const top = topAt(s, x, z);
      if (Number.isFinite(top)) here.push({ prop: s.kind, of: s.kind, x, z, width: 1, length: 1, top, bottom: s.bottom ?? -1, surface: s.surface });
    }
    return [ground, ...levelsAt(here, x, z).filter((y) => y > ground + 0.01).reverse()];
  };
  /** The highest level a step up from y reaches, else the ground. */
  const under = (levels: number[], y: number) => levels.filter((l) => l <= y + CLIMB).at(-1) ?? levels[0];
  const levels = (x: number, z: number) => levelsOf(near(x, z, x, z), x, z);
  const stands = (at: Vec3) => levels(at[0], at[2]).some((l) => Math.abs(l - at[1]) < STANDING);
  const follow = (from: Vec3, x: number, z: number) => {
    if (!stands(from)) return undefined;
    const dx = x - from[0], dz = z - from[2];
    const boxes = near(from[0], from[2], x, z);
    const steps = Math.ceil(Math.hypot(dx, dz) / STEP);
    let y = from[1];
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      y = under(levelsOf(boxes, from[0] + dx * k, from[2] + dz * k), y);
    }
    return y;
  };
  return {
    levels,
    follow,
    tiltAt(at, heading) {
      if (!stands(at)) return { pitch: 0, roll: 0 };
      /** The slope along a direction; past an edge (a drop, a wall) only its other side counts. */
      const slope = (x: number, z: number) => {
        const rises: number[] = [];
        for (const d of [-REACH, REACH]) {
          const y = under(levels(at[0] + x * d, at[2] + z * d), at[1] + REACH);
          if (Math.abs(y - at[1]) <= REACH * 1.01) rises.push((y - at[1]) / d);
        }
        return rises.length ? rises.reduce((a, b) => a + b) / rises.length : 0;
      };
      const sin = Math.sin(heading), cos = Math.cos(heading);
      const ahead = normalize([sin, slope(sin, cos), cos]);
      const right: Vec3 = [cos, slope(cos, -sin), -sin];
      const up = normalize(cross(ahead, right));
      const { pitch, roll } = anglesOf([cross(up, ahead), up, ahead]);
      return Math.hypot(pitch, roll) < LEVEL ? { pitch: 0, roll: 0 } : { pitch, roll };
    },
  };
}
