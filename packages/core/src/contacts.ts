// Points of the aircraft that can touch the ground: wheels, and hard points (wingtips, nose,
// tail, top). Each is a spring and damper against the World's terrain, with friction. A crash
// is a contact hitting or sliding harder than it can take.
import type { AircraftState } from './flightModel.ts';
import {
  add, conjugate, cross, dot, normalize, rotate, scale, sub, type Vec3,
} from './math.ts';
import type { World } from './world.ts';

export interface Contact {
  /** Body axes, metres from the centre of gravity. */
  at: Vec3;
  /** Wheels roll forward and grip sideways; a steered wheel turns with the rudder. */
  wheel?: 'fixed' | 'steered';
  /** Crash when hitting the ground faster than this along its normal, m/s. */
  crashSpeed: number;
  /** Hard points: crash when sliding faster than this, m/s. Missing: scraping is harmless. */
  crashSlide?: number;
}

/** How hard the ground pushes back: per contact, N/m and N·s/m. */
export interface Suspension { stiffness: number; damping: number }

/** Springs that hold the mass `restDepth` deep on `wheels` wheels, damped near critically. */
export function suspension(mass: number, wheels: number, restDepth = 0.01): Suspension {
  const stiffness = mass * 9.81 / (wheels * restDepth);
  return { stiffness, damping: 1.4 * Math.sqrt(stiffness * mass / wheels) };
}

const ROLLING = 0.04; // wheel rolling friction
const GRIP = 0.8; // wheel sideways and hard-point friction
const SCRAPE = 0.5;
/** Below these speeds (m/s) friction fades to zero, so the aircraft can rest without jitter. */
const ROLL_SOFT = 0.2, GRIP_SOFT = 0.05;

const soft = (v: number, width: number) => Math.max(-1, Math.min(1, v / width));

export interface ContactResult {
  force: Vec3; // world axes
  moment: Vec3; // body axes
  /** A wheel is touching. */
  onGround: boolean;
  crashed: boolean;
}

/** steer: the steered wheel's angle in rad, positive to the right. */
export function contactForces(
  s: AircraftState, contacts: readonly Contact[], spring: Suspension, steer: number, world: World,
): ContactResult {
  const result: ContactResult = { force: [0, 0, 0], moment: [0, 0, 0], onGround: false, crashed: false };
  const q = s.orientation;
  for (const c of contacts) {
    const p = add(s.position, rotate(q, c.at));
    const depth = world.heightAt(p[0], p[2]) - p[1];
    if (depth <= 0) continue;
    const n = world.normalAt(p[0], p[2]);
    const v = add(s.velocity, rotate(q, cross(s.rates, c.at)));
    const vn = dot(v, n);
    if (-vn > c.crashSpeed) result.crashed = true;
    const press = Math.max(0, spring.stiffness * depth * n[1] - spring.damping * vn);
    const along = sub(v, scale(n, vn));
    let friction: Vec3;
    if (c.wheel) {
      const angle = c.wheel === 'steered' ? steer : 0;
      const heading = rotate(q, [Math.sin(angle), 0, Math.cos(angle)]);
      const forward = normalize(sub(heading, scale(n, dot(heading, n))));
      const side = cross(n, forward);
      friction = add(
        scale(forward, -ROLLING * press * soft(dot(along, forward), ROLL_SOFT)),
        scale(side, -GRIP * press * soft(dot(along, side), GRIP_SOFT)),
      );
      result.onGround = true;
    } else {
      const slide = Math.hypot(...along);
      if (c.crashSlide !== undefined && slide > c.crashSlide) result.crashed = true;
      friction = scale(normalize(along), -SCRAPE * press * soft(slide, ROLL_SOFT));
    }
    const f = add(scale(n, press), friction);
    result.force = add(result.force, f);
    result.moment = add(result.moment, cross(c.at, rotate(conjugate(q), f)));
  }
  return result;
}
