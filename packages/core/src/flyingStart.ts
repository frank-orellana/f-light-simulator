// A start picked where an RC aircraft can't stand, or has no way to take off, is one in the air over it (docs/DECISIONS.md, Maps and content).
import type { FlightModel, SpawnOptions } from './flightModel.ts';
import { NEUTRAL } from './input.ts';
import type { MapAnchor } from './map.ts';
import { STEP } from './simulation.ts';
import { startsAnywhere, type StartKind } from './starts.ts';
import { touch, type World } from './world.ts';

/** How long it is left alone on the ground to see whether it stands, s, and how far it may slide or roll in that time, m: an airplane about as on a slope of 15°. */
const TRIAL = 3, SLIDES = 1, ROLLS = 9;
/** A way out for an airplane: so far without a wall, a trunk or a step up of so much in a metre, m; looked for in so many directions. */
const WAY_OUT = 10, STEP_UP = 0.6, WAYS = 12;
/** Over the ground, m: how high an airplane starts, and what hovers; the first that is clear. */
const FLIES = [30, 45, 60, 90], HOVERS = [3, 6, 12, 25, 45];
const SPEED = 15;
/** An airplane's way ahead is clear so far, and so high over what is under it, m. */
const AHEAD = 150, OVER = 10, EVERY = 3;
/** The ways it may head, from the chosen one outwards, rad. */
const TURNS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].map((n) => (n * Math.PI) / 6);

const at = touch();

/** Whether the aircraft, left alone there, stays: it neither falls over nor slides away. */
function stands(model: FlightModel, world: World, [x, , z]: MapAnchor['position'], heading: number, may: number) {
  model.reset([x, world.heightAt(x, z), z], heading);
  for (let t = 0; t < TRIAL; t += STEP) {
    model.step(NEUTRAL, STEP, world, t);
    if (model.state.crashed) return false;
  }
  return Math.hypot(model.state.position[0] - x, model.state.position[2] - z) <= may;
}

/** Whether an airplane there can roll away somewhere: along a deck, out between trees. */
function hasWayOut(world: World, x: number, z: number) {
  for (let way = 0; way < WAYS; way++) {
    const sin = Math.sin((way * 2 * Math.PI) / WAYS), cos = Math.cos((way * 2 * Math.PI) / WAYS);
    let before = world.heightAt(x, z), d = 1;
    for (; d <= WAY_OUT; d++) {
      const px = x + sin * d, pz = z + cos * d, h = world.heightAt(px, pz);
      if (h - before > STEP_UP || world.touchAt([px, h + 0.5, pz], at).depth > 0) break;
      before = h;
    }
    if (d > WAY_OUT) return true;
  }
  return false;
}

function clearAhead(world: World, x: number, y: number, z: number, heading: number) {
  for (let d = 0; d <= AHEAD; d += EVERY) {
    const px = x + Math.sin(heading) * d, pz = z + Math.cos(heading) * d;
    if (y - world.heightAt(px, pz) < OVER || world.touchAt([px, y, pz], at).depth > 0) return false;
  }
  return true;
}

/**
 * Where an RC aircraft starts flying instead of on the ground at `start`; undefined: it can start there. An airplane where it is too steep to
 * stand or it has no way out, heading as chosen or the nearest way with nothing before it; what hovers only where it can't stand. It is tried
 * with the aircraft itself, which is to be put back (reset) afterwards, on ground that is loaded.
 */
export function flyingStart(model: FlightModel, world: World, kind: StartKind, start: MapAnchor): MapAnchor | undefined {
  if (!startsAnywhere(kind) || start.spawn) return undefined;
  const { position, heading } = start, [x, , z] = position, ground = world.heightAt(x, z), flies = kind === 'rcAirplane';
  if (stands(model, world, position, heading, flies ? ROLLS : SLIDES) && (!flies || hasWayOut(world, x, z))) return undefined;
  const from = (spawn: SpawnOptions, way = heading): MapAnchor => ({ ...start, heading: way, spawn });
  if (!flies) return from({ agl: HOVERS.find((agl) => world.touchAt([x, ground + agl, z], at).depth <= 0) ?? HOVERS[0] });
  for (const agl of FLIES) for (const turn of TURNS) {
    if (clearAhead(world, x, ground + agl, z, heading + turn)) return from({ agl, speed: SPEED }, heading + turn);
  }
  return from({ agl: FLIES[FLIES.length - 1], speed: SPEED });
}
