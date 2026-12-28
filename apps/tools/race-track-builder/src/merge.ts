// Two versions of a race or a map's scenery put together (CompareVersions.vue): `mine`, and
// `theirs`, saved or released elsewhere since. Against the version both began from it is known who
// changed each thing, so only what both changed needs a choice.
import { trackToJson } from '@f-light/core/editor/trackJson';
import type { MapObjects } from '@f-light/core/props';
import type { RaceTrack } from '@f-light/core/race/track';
import { sceneryJson } from './release.ts';

export type Side = 'mine' | 'theirs';
export type What = 'gate' | 'slot' | 'object' | 'road' | 'building' | 'field';
export const FIELDS = [
  'sequence', 'layout', 'format', 'laps', 'start', 'missedGate', 'penaltySeconds', 'crash', 'solidGates', 'guide', 'suggested',
  'raceRadius', 'flyArea', 'outsideCountdown',
] as const;
export interface Difference {
  key: string;
  what: What;
  /** The item's id, or the field's name. */
  id: string;
  /** undefined: not there. */
  was: unknown; mine: unknown; theirs: unknown;
  /** Who changed it; both: a choice is needed. */
  by: Side | 'both';
}
export type Choices = Readonly<Record<string, Side>>;
/** The side a difference takes; undefined: not chosen yet. */
export const sideOf = (d: Difference, choices: Choices): Side | undefined => choices[d.key] ?? (d.by === 'both' ? undefined : d.by);

/** The same whatever the order of the keys. */
const text = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? '';
/** As the files have them, so that rounding or a tilt of 0 is no difference. */
const plainScenery = (layer: MapObjects) => JSON.parse(sceneryJson(layer)) as MapObjects;
function plainRace(race: RaceTrack): RaceTrack {
  const plain = JSON.parse(trackToJson(race)) as RaceTrack;
  return plain.scenery ? { ...plain, scenery: plainScenery(plain.scenery) } : plain;
}
export const sameRace = (a: RaceTrack, b: RaceTrack) => text(plainRace(a)) === text(plainRace(b));

interface Item { id: string }
/** One value's difference; known: there is a version both began from. */
function differ(what: What, id: string, was: unknown, mine: unknown, theirs: unknown, known: boolean): Difference[] {
  if (text(mine) === text(theirs)) return [];
  const by = !known ? 'both' : text(theirs) === text(was) ? 'mine' : text(mine) === text(was) ? 'theirs' : 'both';
  return [{ key: `${what}/${id}`, what, id, was, mine, theirs, by }];
}
function items(what: What, was: readonly Item[] | undefined, mine: readonly Item[] = [], theirs: readonly Item[] = [], taken?: Set<string>): Difference[] {
  const find = (list: readonly Item[] | undefined, id: string) => list?.find((o) => o.id === id);
  return [...new Set([...theirs, ...mine].map((o) => o.id))].flatMap((id) => {
    const [a, b, c] = [find(was, id), find(mine, id), find(theirs, id)];
    // Two new things that only got the same id: both stay, mine under another.
    if (taken && was && !a && b && c && text(b) !== text(c)) {
      let n = 2;
      while (taken.has(`${id}-${n}`)) n++;
      const own = `${id}-${n}`;
      taken.add(own);
      return [...differ(what, id, undefined, undefined, c, true), ...differ(what, own, undefined, { ...b, id: own }, undefined, true)];
    }
    return differ(what, id, a, b, c, !!was);
  });
}

export function compareScenery(was: MapObjects | null | undefined, mine: MapObjects | undefined, theirs: MapObjects | undefined): Difference[] {
  const [a, b, c] = [was, mine, theirs].map((layer) => (layer ? plainScenery(layer) : undefined));
  // null: not known. A race with no scenery had none.
  const known = was !== null;
  const taken = new Set([b, c].flatMap((l) => [...(l?.objects ?? []), ...(l?.roads ?? []), ...(l?.removed ?? [])]).map((o) => o.id));
  return [
    ...items('object', known ? a?.objects ?? [] : undefined, b?.objects, c?.objects, taken),
    ...items('road', known ? a?.roads ?? [] : undefined, b?.roads, c?.roads, taken),
    ...items('building', known ? a?.removed ?? [] : undefined, b?.removed, c?.removed, taken),
  ];
}
export function compareRace(was: RaceTrack | null, mine: RaceTrack, theirs: RaceTrack): Difference[] {
  const [b, c] = [plainRace(mine), plainRace(theirs)];
  const a = was && plainRace(was);
  return [
    ...items('gate', a?.gates, b.gates, c.gates),
    ...FIELDS.flatMap((f) => differ('field', f, a?.[f], b[f], c[f], !!a)),
    ...items('slot', a?.slots, b.slots, c.slots),
    ...compareScenery(a ? a.scenery : null, b.scenery, c.scenery),
  ];
}

/** The differences' chosen sides over what is the same in both. In the order of `theirs`, mine after. */
function join<T extends Item>(what: What, theirs: readonly T[] = [], differences: readonly Difference[], choices: Choices): T[] {
  const picked = new Map(differences.filter((d) => d.what === what).map((d) => [d.id, d[sideOf(d, choices) ?? 'mine'] as T | undefined]));
  const kept = theirs.flatMap((o) => {
    const item = picked.has(o.id) ? picked.get(o.id) : o;
    picked.delete(o.id);
    return item ? [item] : [];
  });
  return [...kept, ...[...picked.values()].filter((o) => o !== undefined)];
}
export function mergeScenery(theirs: MapObjects, differences: readonly Difference[], choices: Choices): MapObjects {
  const { removed: _, ...rest } = theirs;
  const removed = join('building', theirs.removed, differences, choices);
  return {
    ...rest, objects: join('object', theirs.objects, differences, choices), roads: join('road', theirs.roads, differences, choices),
    ...(removed.length ? { removed } : {}),
  };
}
export function mergeRace(mine: RaceTrack, theirs: RaceTrack, differences: readonly Difference[], choices: Choices): RaceTrack {
  const race = plainRace(theirs);
  const fields = differences.filter((d) => d.what === 'field').map((d) => [d.id, d[sideOf(d, choices) ?? 'mine']]);
  const gates = join('gate', race.gates, differences, choices);
  const ids = new Set(gates.map((g) => g.id));
  const merged = { ...race, ...Object.fromEntries(fields), id: mine.id, gates, slots: join('slot', race.slots, differences, choices) } as RaceTrack;
  const scenery = mergeScenery(race.scenery ?? { map: race.map, version: mine.scenery?.version ?? 1, objects: [], roads: [] }, differences, choices);
  if (scenery.objects.length || scenery.roads.length || scenery.removed) merged.scenery = scenery;
  else delete merged.scenery;
  // The order can come from one side and a gate's removal from the other.
  return { ...merged, sequence: merged.sequence.filter((s) => ids.has(s.gate)) };
}
