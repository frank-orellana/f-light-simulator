import { finiteState, type FlightModel } from './flightModel.ts';
import type { Controls } from './input.ts';
import { FLAT_WORLD, type World } from './world.ts';

export type SimEventType = 'takeoff' | 'landing' | 'crash';
export interface SimEvent { type: SimEventType; id: string; time: number }

export const STEP = 1 / 240;
/** The most simulated seconds one advance runs: a 0.1 s frame at 4× fast forward. */
export const MAX_ADVANCE = 0.4;

/**
 * Owns the clock and every aircraft. No DOM or renderer, so it can later run in tests,
 * on a server (multiplayer), or under a mission that listens to events.
 */
export class Simulation {
  time = 0;
  private pending = 0;
  private aircraft = new Map<string, FlightModel>();
  /** The same, as pairs made once: going through the map makes one for each step (64 bytes, pnpm alloc). */
  private pairs: [string, FlightModel][] = [];
  private listeners = new Set<(e: SimEvent) => void>();

  /** The ground and air every aircraft flies in. */
  world: World;

  constructor(world: World = FLAT_WORLD) { this.world = world; }

  add(id: string, model: FlightModel) {
    this.aircraft.set(id, model);
    this.pairs = [...this.aircraft];
  }

  get(id: string): FlightModel {
    const model = this.aircraft.get(id);
    if (!model) throw new Error(`Unknown aircraft: ${id}`);
    return model;
  }

  on(listener: (e: SimEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Seconds passed but not yet flown: less than a STEP, flown with the next frame's. */
  get ahead() { return this.pending; }

  /**
   * Advance by elapsed seconds in fixed steps. Callers cap a long real frame (a hitch, a
   * paused tab) before any fast forward; past MAX_ADVANCE the time is dropped, not caught up.
   * An elapsed that is no number passes no time. A step that leaves an aircraft's state no number
   * (finiteState) is the last of the call: the caller sees it and puts the aircraft back.
   */
  advance(elapsed: number, controlsFor: (id: string) => Controls) {
    if (!Number.isFinite(elapsed)) return;
    this.pending = Math.min(this.pending + elapsed, MAX_ADVANCE); // what a call cut off by an error left is not caught up either
    while (this.pending >= STEP) {
      this.pending -= STEP;
      this.time += STEP;
      for (let i = 0; i < this.pairs.length; i++) {
        const id = this.pairs[i][0], model = this.pairs[i][1];
        const { onGround, crashed } = model.state;
        model.step(controlsFor(id), STEP, this.world, this.time);
        const now = model.state;
        if (!finiteState(now)) { this.pending = 0; return; }
        if (!crashed && now.crashed) this.emit('crash', id);
        else if (onGround && !now.onGround) this.emit('takeoff', id);
        else if (!onGround && now.onGround) this.emit('landing', id);
      }
    }
  }

  private emit(type: SimEventType, id: string) {
    for (const listener of this.listeners) listener({ type, id, time: this.time });
  }
}
