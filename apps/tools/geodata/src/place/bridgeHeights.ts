// A hand-made bridge at its true height. Those of Boston's own model that no survey is behind are metres off a laser
// scan of their decks (the Longfellow 2 to 5 m too low, the Tobin tilted by 25 m); the surveyed ones agree to 0.2 m.
// scanBridgeHeights.ts measures by how much, here and there along each (scans/boston-bridges.heights.json).
import { readFileSync } from 'node:fs';

/** Where a bridge was measured: m east and north of its middle, how much higher its deck is than the model's, and the model's deck there, m from the sea. */
export type Measured = readonly (readonly [east: number, north: number, off: number, deck: number])[];
export interface BridgeHeights { name: string; lat: number; lon: number; at: Measured }

/** A deck, with the beams under it, is no deeper than this, m: all of it moves as one. */
const DEEP = 3;
/** How far a measurement reaches before the next ones count as much, m. */
const REACH = 15;
/** Decks at other heights are others: a metre up or down counts as this many along, for the first few. */
const APART = 6, FEW = 6;

let known: Record<string, BridgeHeights> | undefined;
/** The measured bridges, by the model's id. */
export const bridgeHeights = () => known ??= JSON.parse(readFileSync(new URL('../../scans/boston-bridges.heights.json', import.meta.url), 'utf8')) as Record<string, BridgeHeights>;

function between(at: Measured, x: number, y: number, z: number): { off: number; deck: number } {
  let sum = 0, off = 0, deck = 0;
  for (const [east, north, o, d] of at) {
    const w = 1 / ((east - x) ** 2 + (north - z) ** 2 + (APART * Math.min(FEW, Math.abs(d - y))) ** 2 + REACH ** 2) ** 2;
    sum += w;
    off += w * o;
    deck += w * d;
  }
  return { off: off / sum, deck: deck / sum };
}

/**
 * The heights (m) of a bridge's corners (east, height, north of its middle), its deck and all above it moved to where
 * the scan has them. A pier's foot stays: what is between is stretched.
 */
export function atTrueHeight(points: readonly (readonly [number, number, number])[], at: Measured): number[] {
  // The feet: the lowest corner of each part of the bridge, and of those round it.
  const PART = 20, feet = new Map<string, number>(), part = (v: number) => Math.floor(v / PART);
  for (const [x, y, z] of points) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const key = `${part(x) + i},${part(z) + j}`;
      feet.set(key, Math.min(y, feet.get(key) ?? Infinity));
    }
  }
  return points.map(([x, y, z]) => {
    const { off, deck } = between(at, x, y, z), under = deck - DEEP, foot = Math.min(feet.get(`${part(x)},${part(z)}`)!, under - 1);
    return y + off * Math.min(1, Math.max(0, (y - foot) / (under - foot)));
  });
}
