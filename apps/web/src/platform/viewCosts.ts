// What frames cost in each camera view, for the performance reports (core telemetry.ts,
// ViewCost). Each frame only adds to a few sums.
import type { ViewCost } from '@f-light/core/telemetry';
import type { FrameCost } from '../render/scene';

/** Longer gaps (the tab was hidden, the device slept) are not frames: skipped. */
const GAP = 1;

interface Sums { seconds: number; frames: number; cpu: number; draws: number; triangles: number; gpu: number; timed: number }

const round = (v: number, digits: number) => Number(v.toFixed(digits));

export function createViewCosts() {
  const sums = new Map<string, Sums>();
  return {
    /** One frame drawn dt seconds after the last one, in this view, at this cost. */
    add(view: string, dt: number, cost: FrameCost) {
      if (dt <= 0 || dt > GAP) return;
      let s = sums.get(view);
      if (!s) sums.set(view, s = { seconds: 0, frames: 0, cpu: 0, draws: 0, triangles: 0, gpu: 0, timed: 0 });
      s.seconds += dt;
      s.frames++;
      s.cpu += cost.cpu;
      s.draws += cost.draws;
      s.triangles += cost.triangles;
      if (cost.gpu) {
        s.gpu += cost.gpu;
        s.timed++;
      }
    },
    /** The averages per view since the last take(), or undefined with none. */
    totals(): Record<string, ViewCost> | undefined {
      if (!sums.size) return undefined;
      const out: Record<string, ViewCost> = {};
      for (const [view, s] of sums) {
        out[view] = {
          seconds: Math.round(s.seconds),
          fps: round(s.frames / s.seconds, 1),
          cpu: round(s.cpu / s.frames, 1),
          draws: Math.round(s.draws / s.frames),
          triangles: Math.round(s.triangles / s.frames / 1000),
          ...(s.timed ? { gpu: round(s.gpu / s.timed, 1) } : {}),
        };
      }
      return out;
    },
    /** totals(), and starts over. */
    take() {
      const out = this.totals();
      sums.clear();
      return out;
    },
  };
}
