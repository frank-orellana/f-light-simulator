// The rules of a flight, for one local pilot: the clock, the field, and the automatic resets
// after a crash or too long outside the perimeter. No DOM or renderer: every UI (web, in-world
// VR, a native client) shows `status` and calls `update` and `reset`.
import type { FlightModel } from './flightModel.ts';
import type { Controls } from './input.ts';
import { rotate, type Vec3 } from './math.ts';
import { distanceFromStart, insideField, waterAt, type FieldMap, type Tree } from './map.ts';
import { Simulation } from './simulation.ts';
import { fieldWorld } from './world.ts';

/** Seconds after a crash before the aircraft is put back on the runway. */
export const CRASH_RESET = 5;
/** Seconds beyond the field's perimeter before the aircraft is put back. */
export const OUTSIDE_RESET = 10;

export interface SessionStatus {
  /** Horizontal metres from the start. */
  distance: number;
  /** Beyond the field's perimeter. */
  outside: boolean;
  /** Whole seconds until the automatic reset after a crash; 0 when not counting. */
  resetIn: number;
  /** Whole seconds left to fly back inside the perimeter; 0 when not counting. */
  returnIn: number;
}

const LOCAL = 'local';
/** Shown counting down from the full number, never 0. */
const wholeSeconds = (left: number | undefined) => (left === undefined ? 0 : Math.max(1, Math.ceil(left)));

export class FlightSession {
  readonly sim: Simulation;
  readonly status: SessionStatus = { distance: 0, outside: false, resetIn: 0, returnIn: 0 };
  private crashLeft: number | undefined; // counts down while crashed and running
  private outsideLeft: number | undefined; // counts down while outside, flying and running

  map: FieldMap;
  /**
   * Seen from the ground view: the aircraft must stay in the smaller flying area, in sight
   * of the pilot (FieldMap.perimeter).
   */
  standing = false;
  /**
   * After a crash, start again where it happened (upright, same heading) instead of at the
   * map's start; not in water or outside the perimeter. A manual reset always goes to the start.
   */
  restartInPlace = false;
  private onReset: () => void;

  /** onReset: called on every reset, manual or automatic (e.g. to recentre touch sticks). */
  constructor(map: FieldMap, model: FlightModel, onReset = () => {}) {
    this.map = map;
    this.onReset = onReset;
    this.sim = new Simulation(fieldWorld(map));
    this.sim.add(LOCAL, model);
    model.reset(this.start(), map.startHeading);
    this.refresh();
  }

  get aircraft(): FlightModel { return this.sim.get(LOCAL); }

  /** Puts a new aircraft on the runway. */
  setAircraft(model: FlightModel) {
    this.sim.add(LOCAL, model);
    this.reset();
  }

  /** The trees that are solid on this map (see fieldWorld); the aircraft stays where it is. */
  setTrees(trees: readonly Tree[]) {
    this.sim.world = fieldWorld(this.map, trees);
  }

  /** Another map: its ground under every aircraft, and back to its start. */
  setMap(map: FieldMap) {
    this.map = map;
    this.sim.world = fieldWorld(map);
    this.reset();
  }

  /** Back on the runway, countdowns cleared. */
  reset() {
    this.crashLeft = undefined;
    this.outsideLeft = undefined;
    this.aircraft.reset(this.start(), this.map.startHeading);
    this.onReset();
    this.refresh();
  }

  /**
   * Called every frame with real elapsed seconds. While not running (paused by a menu) the
   * aircraft and the countdowns stand still, but status stays current.
   */
  update(elapsed: number, controls: Controls, running: boolean) {
    if (running) this.sim.advance(elapsed, () => controls);
    const s = this.aircraft.state;
    if (!s.crashed) this.crashLeft = undefined;
    else if (running) {
      this.crashLeft = (this.crashLeft ?? CRASH_RESET) - elapsed;
      if (this.crashLeft <= 0) return this.restart();
    }
    const outside = !insideField(this.map, s.position[0], s.position[2], this.standing);
    // A crash has its own countdown; otherwise flying back in cancels this one.
    if (!outside || s.crashed) this.outsideLeft = undefined;
    else if (running) {
      this.outsideLeft = (this.outsideLeft ?? OUTSIDE_RESET) - elapsed;
      if (this.outsideLeft <= 0) return this.reset();
    }
    this.refresh();
  }

  /** After a crash: where it happened if asked for and possible, else the start. */
  private restart() {
    const { position: [x, , z], orientation } = this.aircraft.state;
    const wet = this.map.water !== undefined && waterAt(this.map.water, x, z);
    if (!this.restartInPlace || wet || !insideField(this.map, x, z, this.standing)) return this.reset();
    this.crashLeft = undefined;
    this.outsideLeft = undefined;
    const nose = rotate(orientation, [0, 0, 1]);
    const heading = Math.atan2(nose[0], nose[2]); // flattened: 0 is +z, positive towards +x
    this.aircraft.reset([x, this.sim.world.heightAt(x, z), z], heading);
    this.onReset();
    this.refresh();
  }

  /** The map's start, on whatever is there: the ground, a runway, a roof. */
  private start(): Vec3 {
    const [x, , z] = this.map.start;
    return [x, this.sim.world.heightAt(x, z), z];
  }

  private refresh() {
    const { position } = this.aircraft.state;
    this.status.distance = distanceFromStart(this.map, position);
    this.status.outside = !insideField(this.map, position[0], position[2], this.standing);
    this.status.resetIn = wholeSeconds(this.crashLeft);
    this.status.returnIn = wholeSeconds(this.outsideLeft);
  }
}
