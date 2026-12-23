// What moved between a map's scenery and a race: until both are released, one alone would show it
// twice or not at all. Shared by the builder and its server (trackFiles.ts), so types only from core.
import type { MapObjects } from '@f-light/core/props';

/** A map's scenery and one race's own; undefined: the race has none, or is not there. */
export interface Layers { map: MapObjects; race: MapObjects | undefined }
export interface Moved { kind: string; toRace: boolean }

const items = (layer?: MapObjects) => [...(layer?.objects ?? []), ...(layer?.roads ?? [])];
const without = (list: MapObjects | undefined, other: MapObjects | undefined) => {
  const ids = new Set(items(other).map((o) => o.id));
  return items(list).filter((o) => !ids.has(o.id));
};

/** What left one side and came to the other, under its id or that id with a number after it (scopes.ts, changeScope). */
export function movedBetween(was: Layers, now: Layers): Moved[] {
  const follow = (from: 'map' | 'race', to: 'map' | 'race') => {
    const came = without(now[to], was[to]);
    return without(was[from], now[from]).flatMap((o) => {
      const at = came.findIndex((c) => c.id === o.id || (c.id.startsWith(o.id + '-') && /^\d+$/.test(c.id.slice(o.id.length + 1))));
      if (at < 0) return [];
      came.splice(at, 1);
      return [{ kind: o.kind, toRace: to === 'race' }];
    });
  };
  return [...follow('map', 'race'), ...follow('race', 'map')];
}

/**
 * The race a map's draft must be released with, after saving `next` of both. Moving everything back
 * unties them. Throws 'paired' when something moves to or from a second race.
 */
export function pairedAfter(paired: string | null, id: string, released: Layers, saved: Layers, next: Layers): string | null {
  const waiting = movedBetween(released, next).length > 0;
  const now = waiting && movedBetween(saved, next).length > 0;
  if (paired && paired !== id) {
    if (now) throw new Error('paired');
    return paired;
  }
  return waiting && (now || paired) ? id : null;
}
