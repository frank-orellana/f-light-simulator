// What a city's property records say of its buildings' walls: what each is finished with and when it was built,
// never whose it is (bostonModels.ts, washingtonRecords.ts).
import { CONCRETE, GLASS, HOUSES, BRICK, METAL, PALE, WOOD, type Colours } from './cityWalls.ts';
import type { Facade } from './simCore.ts';

/** finish: '' where the records have none; year: 0. */
export interface Walls { finish: string; year: number }

/**
 * What most of a parcel's records say (a block of flats has one for each), and the last year they have. least: the share of them
 * that have to say it, those without a finish too: of a museum's land, one of three brick is not what the museum is made of.
 */
export function mostSaid(records: Iterable<Walls & { id: string }>, least = 0): Map<string, Walls> {
  const votes = new Map<string, Map<string, number>>(), years = new Map<string, number>(), count = new Map<string, number>();
  for (const { id, finish, year } of records) {
    count.set(id, (count.get(id) ?? 0) + 1);
    if (year) years.set(id, year);
    if (!finish) continue;
    const of = votes.get(id) ?? new Map<string, number>();
    of.set(finish, (of.get(finish) ?? 0) + 1);
    votes.set(id, of);
  }
  const all = new Map<string, Walls>();
  for (const id of new Set([...votes.keys(), ...years.keys()])) {
    const [finish, times] = [...(votes.get(id) ?? [])].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    all.set(id, { finish: times >= least * count.get(id)! ? finish : '', year: years.get(id) ?? 0 });
  }
  return all;
}

/** How the records' finishes look; the first that fits. */
const FINISHES: readonly (readonly [RegExp, Facade, Colours])[] = [
  [/concr & glass/i, 'office', CONCRETE],
  [/glass/i, 'glass', GLASS],
  [/brick\/stone/i, 'brick', HOUSES],
  [/^brick|brck|sill/i, 'brick', BRICK],
  [/stone|marble/i, 'office', PALE],
  [/concr|stucco|tile/i, 'office', CONCRETE],
  [/block/i, 'hall', CONCRETE],
  [/metal siding|corrug/i, 'hall', METAL],
  [/vinyl|wood|frame|cement board|asbestos|asphalt|alum/i, 'boards', WOOD],
];
/** Nothing as tall as this has walls of boards, m: a slip of the records. */
const TALLEST_BOARDS = 25;
/** The kind of wall and the colours that a finish stands for, on a building so tall; undefined: it tells nothing. */
export function finished(finish: string | undefined, tall: number): readonly [Facade, Colours] | undefined {
  const [, facade, colours] = FINISHES.find(([is]) => finish && is.test(finish)) ?? [];
  return facade && colours && !(facade === 'boards' && tall > TALLEST_BOARDS) ? [facade, colours] : undefined;
}

/** A piece of land: its rings (lon, lat), holes too. */
export interface Parcel { id: string; rings: readonly (readonly (readonly [number, number])[])[] }
/** Asks which pieces of land a place is on, the smallest first: a city's map may have one over another. */
export function parcelFinder(parcels: Iterable<Parcel>): (lat: number, lon: number) => string[] {
  const all = [...parcels].flatMap(({ id, rings }) => {
    const box = rings.flat().reduce(([w, s, e, n], [x, y]) => [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)], [Infinity, Infinity, -Infinity, -Infinity]);
    return rings.length ? [{ id, rings, box, size: (box[2] - box[0]) * (box[3] - box[1]) }] : [];
  }).sort((a, b) => a.size - b.size);
  return (lat, lon) => all.filter(({ rings, box: [w, s, e, n] }) => {
    if (lon < w || lon > e || lat < s || lat > n) return false;
    let is = false;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x, y] = ring[i], [p, q] = ring[j];
      if ((y > lat) !== (q > lat) && lon < x + (p - x) * (lat - y) / (q - y)) is = !is;
    }
    return is;
  }).map(({ id }) => id);
}
