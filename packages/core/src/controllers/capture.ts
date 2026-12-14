// The capture flow's eyes: which raw channel moved since listening began, and what kind of
// input it looks like (docs/CONTROLLER_DB.md, "Capture"). Plain data, fed raw values.
import type { InputKind } from './db.ts';

interface Track { rest: number; min: number; max: number; levels: number[]; samples: number }

/** A raw value this far from where it started counts as moved. */
export const MOVED = 0.4;
/** Values closer than this are one level of a switch or hat. */
const LEVEL = 0.12;
const HAT_REST = 9 / 7;

/** What a moved channel looks like. */
export interface KindGuess {
  kind: InputKind;
  positions?: number;
  selfCentring?: boolean;
  /** Where it rests, for the channel's fact. */
  rest: number;
}

export class ChannelWatch {
  private tracks: Track[] = [];
  /** How many of the raw values are axes (the rest are buttons). */
  readonly axes: number;
  constructor(axes: number) { this.axes = axes; }

  /** Starts over: the current values become each channel's rest. */
  reset() { this.tracks = []; }

  update(values: readonly number[]) {
    values.forEach((v, i) => {
      const t = this.tracks[i] ??= { rest: v, min: v, max: v, levels: [v], samples: 0 };
      t.min = Math.min(t.min, v);
      t.max = Math.max(t.max, v);
      t.samples++;
      if (!t.levels.some((l) => Math.abs(l - v) < LEVEL) && t.levels.length < 12) t.levels.push(v);
    });
  }

  /** Channels that moved, the one that travelled furthest first. */
  moved(): number[] {
    return this.tracks.map((t, i) => [i, Math.max(t.max - t.rest, t.rest - t.min)] as const)
      .filter(([, travel]) => travel > MOVED).sort((a, b) => b[1] - a[1]).map(([i]) => i);
  }

  /**
   * A guess from how the channel moved: a button is a button; an axis that held a few
   * separate values is a switch (or a hat, resting out of range); one resting at an end is a
   * trigger or a throttle; one resting in the middle that went both ways is a stick.
   * `now`: where it is at the moment, to tell a self-centring stick from a knob.
   */
  guess(channel: number, now: number): KindGuess | null {
    const t = this.tracks[channel];
    if (!t) return null;
    if (channel >= this.axes) return { kind: 'button', rest: t.rest };
    if (Math.abs(t.rest - HAT_REST) < 0.05) return { kind: 'hat', rest: t.rest };
    // A switch jumps: few distinct levels, all near -1, 0 or 1.
    const steps = t.levels.filter((l) => Math.abs(l) > 0.85 || Math.abs(l) < 0.15);
    if (t.levels.length <= 3 && steps.length === t.levels.length && t.samples > 2) {
      return { kind: 'switch', positions: Math.max(2, t.levels.length), rest: t.rest };
    }
    const atEnd = Math.abs(Math.abs(t.rest) - 1) < 0.15;
    if (atEnd) return { kind: 'trigger', selfCentring: Math.abs(now - t.rest) < 0.1, rest: t.rest };
    const bothWays = t.max - t.rest > MOVED && t.rest - t.min > MOVED;
    return { kind: bothWays ? 'stick' : 'slider', selfCentring: Math.abs(now - t.rest) < 0.1, rest: t.rest };
  }

  /** Whether every channel is back where it started (to stop reading menus off a held input). */
  atRest(values: readonly number[]): boolean {
    return values.every((v, i) => !this.tracks[i] || Math.abs(v - this.tracks[i].rest) < MOVED / 2);
  }
}
