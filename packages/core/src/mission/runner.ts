// The mission runner: one pilot's run through a mission's objectives, in order. It listens to
// Simulation.on for takeoffs, landings and crashes (ARCHITECTURE.md, "Seams": missions
// subscribe to the simulation and read state), and is told the aircraft's state after each
// advance for the triggers that depend on where it is (zones, gates). Times are sim time; a
// gate's crossing is timed inside the move, as races do, so results do not hang on frame rate.
import type { AircraftState } from '../flightModel.ts';
import { gateCrossing } from '../gates.ts';
import type { Vec3 } from '../math.ts';
import type { SimEvent, Simulation } from '../simulation.ts';
import { inZone, type Mission, type MissionObjective } from './mission.ts';

export type MissionPhase = 'flying' | 'complete' | 'failed';
export type MissionFailure = 'crash' | 'timeUp';

export type MissionEventType = 'objective' | 'complete' | 'failed';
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
  /** A zone held: seconds held so far and needed; null otherwise. */
  held: { seconds: number; needed: number } | null;
  reason: MissionFailure | null;
}

export class MissionRunner {
  readonly mission: Mission;
  readonly startTime: number;
  phase: MissionPhase = 'flying';
  index = 0;
  reason: MissionFailure | null = null;
  private endTime: number | null = null;
  private prev: { time: number; position: Vec3 } | null = null;
  /** When the aircraft last came into the next objective's zone (a held zone); null when outside. */
  private entered: number | null = null;
  private lastTime: number;
  private listeners = new Set<(e: MissionEvent) => void>();

  constructor(mission: Mission, startTime = 0) {
    this.mission = mission;
    this.startTime = startTime;
    this.lastTime = startTime;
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
    if (this.phase !== 'flying') return;
    if (this.timeUp(e.time)) return;
    const next = this.next();
    if (e.type === 'crash') {
      if (this.mission.failOnCrash) this.fail(e.time, 'crash');
      return;
    }
    if (!next) return;
    const t = next.trigger;
    if (e.type === 'takeoff' && t.kind === 'takeoff') this.done(e.time);
    else if (e.type === 'landing' && t.kind === 'landing') {
      const speed = Math.hypot(...state.velocity);
      if ((!t.zone || inZone(t.zone, state.position)) && (t.maxSpeed === undefined || speed <= t.maxSpeed)) this.done(e.time);
    }
  }

  /** After each advance: where the aircraft is now, for zones, gates and the time limit. */
  update(time: number, state: AircraftState) {
    const prev = this.prev;
    this.prev = { time, position: [...state.position] };
    this.lastTime = time;
    if (this.phase !== 'flying' || this.timeUp(time)) return;
    const next = this.next();
    if (!next || state.crashed) return;
    const t = next.trigger;
    if (t.kind === 'zone') {
      const slow = t.maxSpeed === undefined || Math.hypot(...state.velocity) <= t.maxSpeed;
      if (!slow || !inZone(t.zone, state.position)) this.entered = null;
      else {
        this.entered ??= time;
        if (time - this.entered >= (t.hold ?? 0)) this.done(time);
      }
    } else if (t.kind === 'gate' && prev) {
      const crossing = gateCrossing(prev.position, state.position, t.gate);
      if (crossing?.result === 'passed') this.done(prev.time + crossing.t * (time - prev.time));
    }
  }

  snapshot(time = this.lastTime): MissionSnapshot {
    const end = this.endTime ?? time;
    const elapsed = Math.max(0, end - this.startTime);
    const next = this.phase === 'flying' ? this.next() : null;
    const hold = next?.trigger.kind === 'zone' && next.trigger.hold ? next.trigger.hold : 0;
    return {
      phase: this.phase,
      index: this.index,
      count: this.mission.objectives.length,
      next,
      time: elapsed,
      timeLeft: this.mission.timeLimit === undefined ? null : Math.max(0, this.mission.timeLimit - elapsed),
      held: hold ? { seconds: this.entered === null ? 0 : Math.min(hold, time - this.entered), needed: hold } : null,
      reason: this.reason,
    };
  }

  private next(): MissionObjective | null {
    return this.mission.objectives[this.index] ?? null;
  }

  private timeUp(time: number): boolean {
    const limit = this.mission.timeLimit;
    if (limit === undefined || time - this.startTime <= limit) return false;
    this.fail(this.startTime + limit, 'timeUp');
    return true;
  }

  private done(time: number) {
    const objective = this.mission.objectives[this.index];
    this.emit({ type: 'objective', time, index: this.index, objective: objective.id });
    this.index++;
    this.entered = null;
    if (this.index >= this.mission.objectives.length) {
      this.phase = 'complete';
      this.endTime = time;
      this.emit({ type: 'complete', time });
    }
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
