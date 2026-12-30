// The mission runner: one pilot's run through a mission's objectives, in order. It listens to
// Simulation.on for takeoffs, landings and crashes (ARCHITECTURE.md, "Seams": missions
// subscribe to the simulation and read state), and is told the aircraft's state after each
// advance for the triggers that depend on where it is and how it turns (zones, gates,
// pursuits, loops and rolls, and an engine failure's time). It carries a delivery's load from
// its load objective to its unload one. Times are sim time; a gate's crossing is timed inside
// the move, as races do, so results do not hang on frame rate.
import type { FlightSpec } from '../aircraft.ts';
import type { AirplaneSpec } from '../airplane.ts';
import type { AircraftState } from '../flightModel.ts';
import { gateCrossing } from '../gates.ts';
import type { Controls } from '../input.ts';
import { rotate, type Vec3 } from '../math.ts';
import type { SimEvent, Simulation } from '../simulation.ts';
import { FlapCalls, type FlapCall } from './flapCalls.ts';
import { FlightPath, type PathPose } from './flightPath.ts';
import { inZone, MANOEUVRE_WINDOW, type Mission, type MissionObjective, type MissionTrigger } from './mission.ts';

/**
 * How much of a whole turn a loop or roll must reach: a little short, for where it starts and
 * stops. A roll less: flown with the nose wandering round, as most are, less of the turn is about
 * the aircraft's own axis (a cone 35° wide each side: 82 %).
 */
export const FULL_TURN: Record<'loop' | 'roll', number> = { loop: 0.9 * 2 * Math.PI, roll: 0.8 * 2 * Math.PI };
/** A loop must point the nose this near straight up on the way round (sine of 53°), so a steep turn is no loop. */
export const NOSE_UP = 0.8;
/** A steep turn: this much of a whole circle, all of it banked at least this far (its cosine: 35°) the right way. */
export const FULL_CIRCLE = 0.95 * 2 * Math.PI, STEEP = Math.cos(35 * Math.PI / 180);

/** Rolling out after a landing: seconds back in the air that are still a bounce, and m/s that are stopped. */
const BOUNCE = 2, STOPPED = 0.5;

export type MissionPhase = 'flying' | 'complete' | 'failed';
/** crash, the time limit, or a delivery's load broken by a hard landing or a crash. */
export type MissionFailure = 'crash' | 'timeUp' | 'cargoDamaged';

/** engineFailure: the mission's engine failure, now (MissionRunner.engineOut from then on).
 *  flaps: a notch of flaps newly called for (the snapshot's flaps). */
export type MissionEventType = 'objective' | 'complete' | 'failed' | 'engineFailure' | 'flaps';
export interface MissionEvent {
  type: MissionEventType;
  time: number;
  /** objective: the one just done (index in the mission and id). */
  index?: number;
  objective?: string;
  /** failed: why. */
  reason?: MissionFailure;
}

export interface MissionSnapshot {
  phase: MissionPhase;
  /** The objective to do next (0-based), and how many there are; index = count when complete. */
  index: number;
  count: number;
  /** The next objective, or null when the mission is over. */
  next: MissionObjective | null;
  /** Seconds since the start (stops at the end). */
  time: number;
  /** Seconds left of the time limit; null without one. */
  timeLeft: number | null;
  /** A zone held, or a pursuit's target kept near: seconds so far and needed; null otherwise. */
  held: { seconds: number; needed: number } | null;
  /** Where a pursuit's target is now and how it lies; null otherwise. */
  target: PathPose | null;
  reason: MissionFailure | null;
  /** A delivery's load is aboard. */
  loaded: boolean;
  /** The engine has failed (the mission's engineFailure). */
  engineOut: boolean;
  /** With the engine out, a notch of flaps that helps now (flapCalls.ts). */
  flaps: FlapCall | null;
}

/** The controls as flown with the engine out: an airplane's throttle held closed. */
export const withEngineOut = (controls: Controls): Controls => ({ ...controls, throttle: 0 });

export class MissionRunner {
  readonly mission: Mission;
  readonly startTime: number;
  phase: MissionPhase = 'flying';
  index = 0;
  reason: MissionFailure | null = null;
  /** A delivery's load is aboard. */
  loaded = false;
  /** The engine has failed: the game flies withEngineOut from now on. */
  engineOut = false;
  private endTime: number | null = null;
  /** When the next objective became next: the start, or when the one before it was done. */
  private since: number;
  private prev: { time: number; position: Vec3 } | null = null;
  /** When the aircraft last came into the next objective's zone (a held zone); null when outside. */
  private entered: number | null = null;
  /** Down gently enough for the next objective's landing, wherever that was, and not off again since. */
  private down = false;
  /** Rolling out (a landing's roll): when it touched down, and when it was last on the ground. */
  private rollout: { since: number; down: number } | null = null;
  /** The next objective's pursuit: the target's distance along its path, and seconds near it. */
  private chase: { path: FlightPath; last: number; distance: number; seconds: number } | null = null;
  /** The next objective's figure: each step's turn about the aircraft's own axis (rad), and whether the nose was up. */
  private turns: { time: number; angle: number; noseUp: boolean }[] = [];
  private lastTime: number;
  private listeners = new Set<(e: MissionEvent) => void>();
  /** The aircraft's flaps, when it has them: called for in the glide after an engine failure. */
  private wing: NonNullable<AirplaneSpec['wing']['flap']> | undefined;
  private flapCalls: FlapCalls | null = null;
  private flaps: FlapCall | null = null;

  /** flight: the aircraft flown, for the flap calls; without it there are none. */
  constructor(mission: Mission, startTime = 0, flight?: FlightSpec) {
    this.wing = flight?.model === 'airplane' ? flight.spec.wing.flap : undefined;
    this.mission = mission;
    this.startTime = startTime;
    this.lastTime = startTime;
    this.since = startTime;
  }

  on(listener: (e: MissionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /**
   * Follows one aircraft's takeoffs, landings and crashes in the simulation, reading its
   * state as each happens. Returns the way to stop.
   */
  attach(sim: Simulation, pilot: string): () => void {
    return sim.on((e) => { if (e.id === pilot) this.handle(e, sim.get(pilot).state); });
  }

  /** A simulation event for this mission's aircraft, with its state at that moment. */
  handle(e: SimEvent, state: AircraftState) {
    if (!this.advanceClock(e.time)) return;
    const next = this.next();
    if (e.type === 'crash') {
      if (this.mission.failOnCrash) this.fail(e.time, 'crash');
      else if (this.loaded) this.fail(e.time, 'cargoDamaged');
      return;
    }
    if (e.type === 'landing' && this.loaded && -state.velocity[1] > (this.mission.cargo?.maxDescent ?? Infinity)) {
      this.fail(e.time, 'cargoDamaged');
      return;
    }
    if (e.type === 'takeoff') this.down = false;
    if (!next) return;
    const t = next.trigger;
    if (e.type === 'takeoff' && t.kind === 'takeoff') this.done(e.time);
    else if (e.type === 'landing' && t.kind === 'landing') {
      this.down = t.maxSpeed === undefined || Math.hypot(...state.velocity) <= t.maxSpeed;
      this.landed(t, e.time, state);
    }
  }

  /** After each advance: where the aircraft is now, for zones, gates and the time limit. */
  update(time: number, state: AircraftState) {
    const prev = this.prev;
    this.prev = { time, position: [...state.position] };
    this.lastTime = time;
    if (this.phase !== 'flying') return;
    const call = this.flapCalls?.update(time, state) ?? null;
    if (call && call !== this.flaps) this.emit({ type: 'flaps', time });
    this.flaps = call;
    const next = this.next();
    // A gate can finish the mission before a failure due later in this frame. A crossing before
    // the gate was next (the objective before it done later in the same frame) does not count.
    if (next?.trigger.kind === 'gate' && prev && !state.crashed) {
      const crossing = gateCrossing(prev.position, state.position, next.trigger.gate, { directional: !next.trigger.eitherWay });
      if (crossing?.result === 'passed') {
        const when = prev.time + crossing.t * (time - prev.time);
        if (when >= this.since && this.advanceClock(when)) this.done(when);
      }
      this.advanceClock(time);
      return;
    }
    if (!this.advanceClock(time) || !next || state.crashed) return;
    const t = next.trigger;
    if (t.kind === 'landing' && this.rollout) {
      const out = this.rollout;
      if (!state.onGround) {
        if (time - out.down > BOUNCE) this.rollout = null; // flying again: land once more
        return;
      }
      out.down = time;
      if (time - out.since >= (t.roll ?? 0) || Math.hypot(...state.velocity) < STOPPED) this.done(time);
    } else if (t.kind === 'landing') {
      if (state.onGround) this.landed(t, time, state); // rolling into the zone
    } else if (t.kind === 'zone') {
      const slow = t.maxSpeed === undefined || Math.hypot(...state.velocity) <= t.maxSpeed;
      if (!slow || !inZone(t.zone, state.position)) this.entered = null;
      else {
        this.entered ??= time;
        if (time - this.entered >= (t.hold ?? 0)) this.done(time);
      }
    } else if (t.kind === 'pursuit') {
      const chase = this.pursued(t, time);
      const dt = Math.max(0, time - chase.last);
      chase.last = time;
      chase.distance += t.speed * dt;
      const target = chase.path.pose(chase.distance).position;
      const p = state.position;
      if (dt > 0 && Math.hypot(p[0] - target[0], p[1] - target[1], p[2] - target[2]) <= t.radius) chase.seconds += dt;
      if (chase.seconds >= t.seconds) this.done(time);
    } else if (t.kind === 'manoeuvre') {
      // Turned about the aircraft's own pitch axis (a loop) or roll axis (a roll) since the
      // last update, from its body rates. A turn one way and back cancels out, but only the latest
      // stretch that turns the most counts: rolling the other way before a roll takes nothing off it.
      if (state.onGround || !prev) { this.turns = []; return; }
      const dt = Math.max(0, time - prev.time);
      if (t.manoeuvre === 'turnLeft' || t.manoeuvre === 'turnRight') {
        const way = t.manoeuvre === 'turnRight' ? 1 : -1, q = state.orientation;
        // The wing on that side down, and neither level nor upside down meanwhile.
        const up = rotate(q, [0, 1, 0])[1];
        if (up > STEEP || up < 0 || rotate(q, [way, 0, 0])[1] >= 0) { this.turns = []; return; }
        this.turns.push({ time, angle: way * rotate(q, state.rates)[1] * dt, noseUp: false });
        while (this.turns.length && this.turns[0].time <= time - (t.within ?? MANOEUVRE_WINDOW)) this.turns.shift();
        if (this.turns.reduce((sum, turn) => sum + turn.angle, 0) >= FULL_CIRCLE) this.done(time);
        return;
      }
      const rate = state.rates[t.manoeuvre === 'loop' ? 0 : 2];
      this.turns.push({ time, angle: rate * dt, noseUp: rotate(state.orientation, [0, 0, 1])[1] >= NOSE_UP });
      const since = time - (t.within ?? MANOEUVRE_WINDOW);
      while (this.turns.length && this.turns[0].time <= since) this.turns.shift();
      let turned = 0, noseUp = t.manoeuvre === 'roll';
      for (let i = this.turns.length - 1; i >= 0; i--) {
        turned += this.turns[i].angle;
        noseUp ||= this.turns[i].noseUp;
        if (noseUp && Math.abs(turned) >= FULL_TURN[t.manoeuvre]) { this.done(time); return; }
      }
    }
  }

  snapshot(time = this.lastTime): MissionSnapshot {
    const end = this.endTime ?? time;
    const elapsed = Math.max(0, end - this.startTime);
    const next = this.phase === 'flying' ? this.next() : null;
    const t = next?.trigger;
    const hold = t?.kind === 'zone' && t.hold ? t.hold : 0;
    return {
      phase: this.phase,
      index: this.index,
      count: this.mission.objectives.length,
      next,
      time: elapsed,
      timeLeft: this.mission.timeLimit === undefined ? null : Math.max(0, this.mission.timeLimit - elapsed),
      held: hold ? { seconds: this.entered === null ? 0 : Math.min(hold, time - this.entered), needed: hold }
        : t?.kind === 'pursuit' ? { seconds: this.chase?.seconds ?? 0, needed: t.seconds } : null,
      target: t?.kind === 'pursuit' ? this.targetPose(t, time) : null,
      reason: this.reason,
      loaded: this.loaded,
      engineOut: this.engineOut,
      flaps: this.phase === 'flying' ? this.flaps : null,
    };
  }

  /** On the ground: the landing is done, or its roll starts, once it is in the zone. */
  private landed(t: Extract<MissionTrigger, { kind: 'landing' }>, time: number, state: AircraftState) {
    if (!this.down || (t.zone && !inZone(t.zone, state.position))) return;
    if (t.roll === undefined) this.done(time);
    else this.rollout ??= { since: time, down: time };
  }

  /** The next objective's pursuit, its target starting out when first asked for. */
  private pursued(t: Extract<MissionTrigger, { kind: 'pursuit' }>, time: number) {
    return this.chase ??= { path: new FlightPath(t.path, t.speed, t.loop), last: time, distance: 0, seconds: 0 };
  }

  private targetPose(t: Extract<MissionTrigger, { kind: 'pursuit' }>, time: number) {
    const { path, distance } = this.pursued(t, time);
    return path.pose(distance);
  }

  private next(): MissionObjective | null {
    return this.mission.objectives[this.index] ?? null;
  }

  /** Process deadlines before both simulation events and frame updates. */
  private advanceClock(time: number): boolean {
    if (this.phase !== 'flying') return false;
    const limit = this.mission.timeLimit;
    const at = this.mission.engineFailure?.at;
    if (at !== undefined && at <= (limit ?? Infinity) && time >= this.startTime + at) this.cutEngine(this.startTime + at);
    if (limit === undefined || time <= this.startTime + limit || this.rollout) return true; // down in time: it rolls out
    this.fail(this.startTime + limit, 'timeUp');
    return false;
  }

  private done(time: number) {
    const objective = this.mission.objectives[this.index];
    this.emit({ type: 'objective', time, index: this.index, objective: objective.id });
    if (objective.cargo) this.loaded = objective.cargo === 'load';
    this.index++;
    this.since = time;
    this.entered = null;
    this.down = false;
    this.rollout = null;
    this.chase = null;
    this.turns = [];
    if (this.index >= this.mission.objectives.length) {
      this.phase = 'complete';
      this.endTime = time;
      this.emit({ type: 'complete', time });
    } else if (this.mission.engineFailure?.after === objective.id) this.cutEngine(time);
  }

  private cutEngine(time: number) {
    if (this.engineOut) return;
    this.engineOut = true;
    const runway = this.mission.engineFailure?.runway;
    if (runway && this.wing) this.flapCalls = new FlapCalls(runway, this.wing, time);
    this.emit({ type: 'engineFailure', time });
  }

  private fail(time: number, reason: MissionFailure) {
    this.phase = 'failed';
    this.reason = reason;
    this.endTime = time;
    this.emit({ type: 'failed', time, reason });
  }

  private emit(e: MissionEvent) {
    for (const listener of this.listeners) listener(e);
  }
}
