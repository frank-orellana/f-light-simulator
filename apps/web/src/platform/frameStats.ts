// Frame-rate statistics, for telemetry and for lowering an automatic graphics preset.
// Each frame only adds to a few counters; the rest is worked out once per second.

/** Frames slower than this count as stutter, in seconds. */
const SLOW = 0.05;
/** Longer gaps (the tab was hidden, the device slept) are not frames: skipped. */
const GAP = 1;

export interface FrameTotals {
  seconds: number;
  /** Frames per second: average, and the slowest and fastest 1-second windows. */
  fps: { avg: number; min: number; max: number };
  /** Share of frames slower than SLOW. */
  slow: number;
  /** Share of the time the radio screen was drawn. */
  radioScreen: number;
}

const round = (v: number, digits: number) => Number(v.toFixed(digits));

/** onSecond gets the frame rate of each 1-second window as it completes. */
export function createFrameStats(onSecond: (fps: number) => void) {
  let windowFrames = 0;
  let windowTime = 0;
  let frames = 0;
  let time = 0;
  let slow = 0;
  let radio = 0;
  let min = Infinity;
  let max = 0;

  return {
    /** One frame drawn dt seconds after the last one. Call only while the game runs. */
    add(dt: number, radioScreen: boolean) {
      if (dt <= 0 || dt > GAP) return;
      frames++;
      time += dt;
      if (dt > SLOW) slow++;
      if (radioScreen) radio += dt;
      windowFrames++;
      windowTime += dt;
      if (windowTime < 1) return;
      const fps = windowFrames / windowTime;
      min = Math.min(min, fps);
      max = Math.max(max, fps);
      windowFrames = 0;
      windowTime = 0;
      onSecond(fps);
    },
    /** Seconds measured since the last take(). */
    get seconds() { return time; },
    /** The totals since the last take(), or null with no full window yet. */
    totals(): FrameTotals | null {
      return max === 0 ? null : {
        seconds: Math.round(time),
        fps: { avg: round(frames / time, 1), min: round(min, 1), max: round(max, 1) },
        slow: round(slow / frames, 3),
        radioScreen: round(radio / time, 2),
      };
    },
    /** totals(), and starts over. */
    take(): FrameTotals | null {
      const totals = this.totals();
      windowFrames = windowTime = frames = time = slow = radio = max = 0;
      min = Infinity;
      return totals;
    },
  };
}
