// The maps kept in memory once loaded: a second flight there starts without reading them again. Each takes 16 to 35 MB (most
// of it trees), so only the last few are, by how much memory there is. What a map loads is in several stores (its place:
// places.ts, its ground: render/field.ts, its trees: render/vegetation.ts), and goes from all of them together.
import { memoryRoom } from './device';
import type { MemoryRoom } from '@f-light/core/device';

/** Two at least: the one flown, and one looked at in the menu meanwhile. */
const MOST: Record<MemoryRoom, number> = { little: 2, some: 3, plenty: 5 };

export function createKeptMaps(most: () => number) {
  /** The maps in use, the last used at the end. */
  const used = new Set<string>();
  const forget: ((map: string) => void)[] = [];
  /** Those on their way to a flight, by how many loads: gone halfway, a map would come without the photos it had by then. */
  const loading = new Map<string, number>();
  let flown: string | undefined;

  /** Past the most, those not used for longest go, never the one flown or one on its way. */
  function trim(wanted?: string) {
    for (const old of used) {
      if (used.size <= most()) return;
      if (old === flown || old === wanted || loading.has(old)) continue;
      used.delete(old);
      for (const drop of forget) drop(old);
    }
  }
  function use(map: string) {
    used.delete(map);
    used.add(map);
    trim(map);
  }

  return {
    /** Things loaded for maps, each by a key of its own (a file, a version). left: told each one that goes with its map. */
    store<V>(left?: (value: V) => void) {
      const kept = new Map<string, { map: string; value: V }>();
      const drop = (map: string) => {
        for (const [key, one] of kept) if (one.map === map) { kept.delete(key); left?.(one.value); }
      };
      forget.push(drop);
      return {
        get(key: string) {
          const one = kept.get(key);
          if (one) use(one.map);
          return one?.value;
        },
        set(map: string, key: string, value: V) {
          kept.set(key, { map, value });
          use(map);
        },
        delete(key: string) { kept.delete(key); },
        /** All of a map's, to load it anew. */
        drop,
      };
    },
    /** The map stays until this load of it is over, also when another is chosen meanwhile. */
    async whileLoading<T>(map: string, load: Promise<T>): Promise<T> {
      loading.set(map, (loading.get(map) ?? 0) + 1);
      try {
        return await load;
      } finally {
        const others = loading.get(map)! - 1;
        if (others) loading.set(map, others);
        else loading.delete(map);
        trim();
      }
    },
    /** The map is the one flown from now on. */
    fly(map: string) {
      flown = map;
      use(map);
    },
  };
}

export const keptMaps = createKeptMaps(() => MOST[memoryRoom()]);
