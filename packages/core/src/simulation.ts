import type { FlightModel } from './flightModel.ts';
import type { Controls } from './input.ts';
import { FLAT_WORLD, type World } from './world.ts';

export type SimEventType = 'takeoff' | 'landing' | 'crash';
export interface SimEvent { type: SimEventType; id: string; time: number }

export const STEP = 1 / 240;

/**
 * Owns the clock and every aircraft. No DOM or renderer, so it can later run in tests,
 * on a server (multiplayer), or under a mission that listens to events.
 */
export class Simulation {
  time = 0;
  private pending = 0;
  private aircraft = new Map<string, FlightModel>();
  private listeners = new Set<(e: SimEvent) => void>();

  /** The ground and air every aircraft flies in. */
  readonly world: World;

  constructor(world: World = FLAT_WORLD) { this.world = world; }

  add(id: string, model: FlightModel) { this.aircraft.set(id, model); }

  get(id: string): FlightModel {
    const model = this.aircraft.get(id);
    if (!model) throw new Error(`Unknown aircraft: ${id}`);
    return model;
  }

  on(listener: (e: SimEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Advance by real elapsed seconds in fixed steps. */
  advance(elapsed: number, controlsFor: (id: string) => Controls) {
    this.pending += Math.min(elapsed, 0.1);
    while (this.pending >= STEP) {
      this.pending -= STEP;
      this.time += STEP;
      for (const [id, model] of this.aircraft) {
        const { onGround, crashed } = model.state;
        model.step(controlsFor(id), STEP, this.world);
        const now = model.state;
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
