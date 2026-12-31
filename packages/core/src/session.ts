// The rules of a flight, for one local pilot: the clock, the field, and the automatic resets
// after a crash or too long outside the perimeter. No DOM or renderer: every UI (web, in-world
// VR, a native client) shows `status` and calls `update` and `reset`.
import type { AircraftState, FlightModel, SpawnOptions } from './flightModel.ts';
import type { Controls } from './input.ts';
import { addScaled, length, rotate, turnBy, type Quat, type Vec3 } from './math.ts';
import { flyingArea, insideArea, waterAt, waterDepth, type Area, type FieldMap, type MapAnchor, type Structure, type Tree } from './map.ts';
import { Simulation } from './simulation.ts';
import { fieldWorld, touch } from './world.ts';
import { DEFAULT_WIND, windFor, windyWorld, type WindSetting } from './wind.ts';
import { assistFromSwitch, DEFAULT_ASSIST, type AssistLevel } from './assist.ts';
import { inPolygon, type Flat } from './race/area.ts';

/** Seconds after a crash before the aircraft is put back on the runway. */
export const CRASH_RESET = 5;
/**
 * Seconds beyond the scenery's edge before the aircraft is put back: time for a full-size
 * aircraft to turn back (a standard-rate turn, 3°/s, takes a minute for 180°).
 */
export const OUTSIDE_RESET = 60;
/** Seconds out of the pilot's sight (the ground view's flying area) before it is put back. */
export const OUT_OF_SIGHT_RESET = 30;
/** A roof this far above the crashed aircraft is still what it was on, m: deeper, it flew under it. */
const ROOM = 1;
/** How far above where it is put back to look for what it would be inside, m. */
const PROBE = 0.5;
/** The share of the hover's lever that ends the wait of what starts in the air standing still. */
const LIFTS = 0.95;

/** Why the aircraft was put back: asked (a reset, another map), a crash, too long outside; or why a crash did not restart where it happened. */
export type PutBackWhy = 'asked' | 'crash' | 'outside' | 'water' | 'outsideArea';
/** The last time the aircraft was put back: where (start, where it crashed, a race's respawn), why, and where it then stood. */
export interface PutBack { to: 'start' | 'inPlace' | 'respawn'; why: PutBackWhy; at: Vec3 }

export interface SessionStatus {
  /** Horizontal metres from the start. */
  distance: number;
  /** The compass way to the start from the aircraft, rad from +z towards +x. */
  startHeading: number;
  /** Beyond the field's perimeter. */
  outside: boolean;
  /** Whole seconds until the automatic reset after a crash; 0 when not counting. */
  resetIn: number;
  /** Whole seconds left to fly back inside the perimeter; 0 when not counting. */
  returnIn: number;
  /** The active flying area (map.ts flyingArea). */
  area: Area;
  /** The flight mode switch picked the assist level flown, not the menu (FlightSession.assist). */
  assistBySwitch: boolean;
}

const LOCAL = 'local';
/** Shown counting down from the full number, never 0. */
const wholeSeconds = (left: number | undefined) => (left === undefined ? 0 : Math.max(1, Math.ceil(left)));

export class FlightSession {
  readonly sim: Simulation;
  readonly status: SessionStatus = { distance: 0, startHeading: 0, outside: false, resetIn: 0, returnIn: 0, area: { x0: 0, x1: 0, z0: 0, z1: 0 }, assistBySwitch: false };
  private crashLeft: number | undefined; // counts down while crashed and running
  private outsideLeft: number | undefined; // counts down while outside, flying and running
  /** Put in the air at its start with no speed (a drone, a helicopter): it waits there for its lever instead of falling. */
  private waiting = false;

  map: FieldMap;
  /**
   * Seen from the ground view: the aircraft must stay in the smaller flying area, in sight
   * of the pilot (FieldMap.perimeter).
   */
  standing = false;
  /** The aircraft's wingspan, m: from the ground view, bigger aircraft stay in sight farther. */
  span = 0;
  /**
   * After a crash, start again where it happened (upright, same heading) instead of at the
   * map's start; not in water or outside the perimeter. A manual reset always goes to the start.
   */
  restartInPlace = false;
  /**
   * Where this aircraft starts instead of the map's start (FieldMap.spots, by the kind of aircraft). Set
   * after the map: another map clears it.
   */
  startAt: MapAnchor | undefined;
  /**
   * Where a crash puts the aircraft back instead of the start (or where it happened): a race
   * puts it past the last gate passed. Called when the crash countdown ends.
   */
  respawn: (() => { at: Vec3; heading: number; spawn?: SpawnOptions }) | undefined;
  /** The last time the aircraft was put back by reset or a crash's countdown: for flight recordings. */
  putBack: PutBack | undefined;
  /** Seconds after a crash before the aircraft is put back (races are quicker). */
  crashDelay = CRASH_RESET;
  /**
   * A race's fly area (race/area.ts; RACING.md, "The race area"): leaving its polygon starts its
   * countdown in place of the flying area's, and at zero the race's crash rule puts the pilot
   * back, as after a crash (respawn). undefined: the flying area, as outside races.
   */
  raceArea: { polygon: readonly Flat[]; countdown: number } | undefined;
  /**
   * The assist level chosen in the menu. A bound flight mode switch picks another
   * (assistFromSwitch), but only once it is moved: the last one touched wins, so a switch
   * left in some position never overrides a choice unnoticed.
   */
  get assist() { return this.chosenAssist; }
  set assist(level: AssistLevel) {
    this.chosenAssist = level;
    this.switchedAssist = undefined;
  }
  private chosenAssist: AssistLevel = DEFAULT_ASSIST;
  private switchedAssist: AssistLevel | undefined;
  private lastSwitch: number | undefined;
  private onReset: () => void;
  /** The ground's height (world y, m) where the flight started. Kept: far from there its tile is no longer loaded. */
  startGround = 0;

  /** onReset: called on every reset, manual or automatic (e.g. to recentre touch sticks). */
  constructor(map: FieldMap, model: FlightModel, onReset = () => {}) {
    this.map = map;
    this.onReset = onReset;
    this.sim = new Simulation(fieldWorld(map));
    this.sim.add(LOCAL, model);
    const at = this.start();
    this.startGround = at[1];
    model.reset(at, map.startHeading);
    this.refresh();
  }

  get aircraft(): FlightModel { return this.sim.get(LOCAL); }

  /**
   * The aircraft where it is at this moment, to draw it: its last whole step carried on over
   * the part of a step left (Simulation.ahead). Drawn at whole steps, it would move by 3 of
   * them one frame and 4 the next: at 15 m/s, 6 cm of shaking for eyes that glide beside it
   * (VR's chase). Only for drawing: rules and gates read aircraft.state.
   */
  drawn(): AircraftState {
    const s = this.aircraft.state, position: Vec3 = [...s.position], orientation: Quat = [...s.orientation];
    if (!s.crashed) {
      addScaled(position, s.velocity, this.sim.ahead);
      turnBy(orientation, s.rates, this.sim.ahead);
    }
    return { ...s, position, orientation };
  }

  /** Puts a new aircraft on the runway. */
  setAircraft(model: FlightModel) {
    this.sim.add(LOCAL, model);
    this.reset();
  }

  /**
   * Another aircraft where this one is: same place and heading, at the same height and
   * speed when flying (the in-flight menu's Resume). A crashed one is put back on its wheels.
   */
  swapAircraft(model: FlightModel) {
    const { position: [x, y, z], velocity, onGround, crashed } = this.aircraft.state;
    const heading = this.heading();
    const agl = y - this.sim.world.heightAt(x, z);
    this.sim.add(LOCAL, model);
    const airborne = !onGround && !crashed && agl > 0;
    this.resetTo([x, 0, z], heading, airborne ? { agl, speed: length(velocity) } : undefined);
  }

  private trees: readonly Tree[] | undefined;
  private solids: readonly Structure[] = [];
  private windSetting: WindSetting = DEFAULT_WIND;

  /**
   * The wind every aircraft flies in (wind.ts, windFor): off, the default, is still air. It
   * blows from where the map's start faces, and stays across maps; the aircraft stays where it is.
   */
  get wind() { return this.windSetting; }
  set wind(setting: WindSetting) {
    if (setting === this.windSetting) return;
    this.windSetting = setting;
    this.sim.world = this.world();
  }

  /** The trees that are solid on this map (see fieldWorld); the aircraft stays where it is. */
  setTrees(trees: readonly Tree[]) {
    this.trees = trees;
    this.sim.world = this.world();
  }

  /** More boxes to hit on this map, such as a race's gates (see fieldWorld); none: []. */
  setSolids(solids: readonly Structure[]) {
    if (!solids.length && !this.solids.length) return;
    this.solids = solids;
    this.sim.world = this.world();
  }

  /** The map's ground, trees and solids, in the wind. */
  private world() {
    const ground = fieldWorld(this.map, this.trees, this.solids);
    const wind = windFor(this.windSetting, this.map.startHeading);
    return wind ? windyWorld(ground, wind) : ground;
  }

  /** Another map: its ground under every aircraft, and back to its start. */
  setMap(map: FieldMap) {
    this.map = map;
    this.startAt = undefined;
    this.trees = undefined;
    this.solids = [];
    this.sim.world = this.world();
    this.reset();
  }

  /** Back on the runway, countdowns cleared. why: for flight recordings (putBack). */
  reset(why: PutBackWhy = 'asked') {
    const spawn = this.startAt?.spawn;
    this.resetTo(this.start(), this.startAt?.heading ?? this.map.startHeading, spawn);
    this.waiting = !!spawn?.agl && !spawn.speed && this.aircraft.hoverLever !== undefined;
    this.noteBack('start', why);
  }

  /** Places the aircraft at a specific ground point (plus optional airborne SpawnOptions), clearing countdowns. */
  resetTo(at: Vec3, heading = 0, spawn?: SpawnOptions) {
    this.crashLeft = undefined;
    this.outsideLeft = undefined;
    this.waiting = false;
    const grounded: Vec3 = [at[0], this.sim.world.heightAt(at[0], at[2]), at[2]];
    this.startGround = grounded[1];
    this.aircraft.reset(grounded, heading, this.wet(at[0], at[2], grounded[1]) ? { ...spawn, afloat: true } : spawn);
    this.onReset();
    this.refresh();
  }

  /**
   * Called every frame with real elapsed seconds. While not running (paused by a menu) the
   * aircraft and the countdowns stand still, but status stays current. 'still': the same, but its
   * parts follow the sticks (FlightModel.pose). An elapsed that is no number passes no time: a
   * countdown it reached would never end.
   */
  update(elapsed: number, controls: Controls, run: boolean | 'still') {
    if (!Number.isFinite(elapsed)) elapsed = 0;
    const model = this.aircraft;
    const position = controls.aux?.flightMode === undefined ? undefined : Math.round(controls.aux.flightMode);
    if (position !== undefined && this.lastSwitch !== undefined && position !== this.lastSwitch) {
      this.switchedAssist = assistFromSwitch(position, this.chosenAssist);
    }
    this.lastSwitch = position;
    // Rescue, held: the easy level levels it whatever the chosen one; let go, back to that one.
    if ('assist' in model) model.assist = controls.aux?.rescue === 1 ? 'easy' : this.switchedAssist ?? this.chosenAssist;
    this.status.assistBySwitch = this.switchedAssist !== undefined;
    if (run === true && this.waiting) {
      this.waiting = (controls.aux?.collective ?? controls.throttle) < (model.hoverLever ?? 0) * LIFTS;
      if (this.waiting) run = 'still';
    }
    const running = run === true;
    if (running) this.sim.advance(elapsed, () => controls);
    else if (run === 'still') model.pose?.(controls, elapsed);
    const s = this.aircraft.state;
    if (!s.crashed) this.crashLeft = undefined;
    else if (running) {
      this.crashLeft = (this.crashLeft ?? this.crashDelay) - elapsed;
      if (this.crashLeft <= 0) return this.restart();
    }
    const outside = !this.inside(s.position[0], s.position[2]);
    // A crash has its own countdown; otherwise flying back in cancels this one.
    if (!outside || s.crashed) this.outsideLeft = undefined;
    else if (running) {
      const countdown = this.raceArea?.countdown ?? (this.standing ? OUT_OF_SIGHT_RESET : OUTSIDE_RESET);
      this.outsideLeft = (this.outsideLeft ?? countdown) - elapsed;
      if (this.outsideLeft <= 0) return this.raceArea && this.respawn ? this.putBackByRace('outside') : this.reset('outside');
    }
    this.refresh();
  }

  /** After a crash: where respawn says, else where it happened if asked for and possible, else the start. */
  private restart() {
    if (this.respawn) return this.putBackByRace('crash');
    const { position: [x, y, z], inWater } = this.aircraft.state;
    if (!this.restartInPlace || inWater || !this.inside(x, z)) return this.reset(!this.restartInPlace ? 'crash' : inWater ? 'water' : 'outsideArea');
    // On what is under it (the street under a bridge, not the deck over it), unless that is water
    // or inside something; else on the top there, as before.
    const world = this.sim.world, under = world.heightAt(x, z, y + ROOM), top = world.heightAt(x, z);
    const h = under < top && !this.wet(x, z, under) && world.touchAt([x, under + PROBE, z], touch()).depth <= 0 ? under
      : this.wet(x, z, top) ? undefined : top;
    if (h === undefined) return this.reset('water');
    this.crashLeft = undefined;
    this.outsideLeft = undefined;
    this.aircraft.reset([x, h, z], this.heading());
    this.onReset();
    this.refresh();
    this.noteBack('inPlace', 'crash');
  }

  /** Where the race's respawn says (its crash rule). */
  private putBackByRace(why: PutBackWhy) {
    const { at, heading, spawn } = this.respawn!(), { startGround } = this;
    this.resetTo(at, heading, spawn);
    this.startGround = startGround; // the same flight goes on
    this.noteBack('respawn', why);
  }

  private noteBack(to: PutBack['to'], why: PutBackWhy) {
    this.putBack = { to, why, at: [...this.aircraft.state.position] };
  }

  /** Whether standing at height h at x, z is in water: only on the ground, not on what stands over it. */
  private wet(x: number, z: number, h: number) {
    if (h > this.sim.world.heightAt(x, z, -Infinity) + PROBE) return false;
    return (this.map.water !== undefined && waterAt(this.map.water, x, z))
      || (!this.map.world?.surfaceAt(x, z) && waterDepth(this.map, x, z, h) > 0);
  }

  /** Where the nose points, flattened: 0 is +z, positive towards +x. */
  private heading() {
    const nose = rotate(this.aircraft.state.orientation, [0, 0, 1]);
    return Math.atan2(nose[0], nose[2]);
  }

  /** The start (startAt's, else the map's), on whatever is there: the ground, a runway, a roof. */
  start(): Vec3 {
    const [x, , z] = this.startAt?.position ?? this.map.start;
    return [x, this.sim.world.heightAt(x, z), z];
  }

  private inside(x: number, z: number) {
    if (this.raceArea) return inPolygon(this.raceArea.polygon, x, z);
    return insideArea(this.area(), x, z);
  }

  /** The flying area as it is now; made anew only when what it comes from has changed. */
  private area(): Area {
    const { map, standing, span, startAt } = this, f = this.areaFor;
    if (f?.map !== map || f.standing !== standing || f.span !== span || f.startAt !== startAt) {
      this.areaFor = { map, standing, span, startAt };
      this.status.area = flyingArea(map, standing, span, startAt?.position);
    }
    return this.status.area;
  }
  private areaFor: { map: FieldMap; standing: boolean; span: number; startAt: MapAnchor | undefined } | undefined;

  /** Whether the start is in water, as far as the ground there is loaded: nothing starts there. */
  startWet(): boolean {
    const [x, y, z] = this.start();
    return this.wet(x, z, y);
  }

  private refresh() {
    const { position } = this.aircraft.state;
    const [x, , z] = this.startAt?.position ?? this.map.start;
    this.status.distance = Math.hypot(position[0] - x, position[2] - z);
    this.status.startHeading = Math.atan2(x - position[0], z - position[2]);
    this.area(); // brings status.area up to date
    this.status.outside = !this.inside(position[0], position[2]);
    this.status.resetIn = wholeSeconds(this.crashLeft);
    this.status.returnIn = wholeSeconds(this.outsideLeft);
  }
}
