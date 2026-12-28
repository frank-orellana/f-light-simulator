import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import '@f-light/core/model/models';
import { parseMapObjects } from '@f-light/core/props';
import { parseTrack } from '@f-light/core/race/track';
import { compareRace, compareScenery, mergeRace, mergeScenery, type Difference } from '../src/merge.ts';

const data = join(import.meta.dirname, '../../../../packages/core/src/data');
const town = parseMapObjects(JSON.parse(readFileSync(join(data, 'maps/town/objects.json'), 'utf8')));
const race = parseTrack(JSON.parse(readFileSync(join(data, 'tracks/town-karting.json'), 'utf8')));
const [a, b, c, d, ...rest] = town.objects;
const turn = <T extends { heading: number }>(o: T, by = 1): T => ({ ...o, heading: o.heading + by });
const brief = (list: Difference[]) => list.map((x) => `${x.key} ${x.by}`).sort();

test('scenery: what one side changed is taken from it, only what both changed asks', () => {
  const extra = { ...a, id: 'new-1' };
  const mine = { ...town, objects: [turn(a), b, turn(c), { ...d, pitch: 0 }, ...rest, extra] };
  const theirs = { ...town, objects: [a, turn(c, 2), d, ...rest, { ...extra, heading: 3 }], roads: town.roads.slice(1) };
  const found = compareScenery(town, mine, theirs);
  assert.deepEqual(brief(found), [
    `object/${a.id} mine`, `object/${b.id} theirs`, `object/${c.id} both`, 'object/new-1 theirs', 'object/new-1-2 mine', `road/${town.roads[0].id} theirs`,
  ].sort());
  const merged = mergeScenery(theirs, found, { [`object/${c.id}`]: 'theirs' });
  const get = (id: string) => merged.objects.find((o) => o.id === id);
  assert.deepEqual([get(a.id), get(b.id), get(c.id)], [turn(a), undefined, turn(c, 2)]);
  assert.deepEqual([get('new-1')!.heading, get('new-1-2')!.heading], [3, extra.heading], 'two new things with one id both stay');
  assert.equal(merged.roads.length, town.roads.length - 1);
  assert.deepEqual(mergeScenery(theirs, found, { [`object/${c.id}`]: 'mine' }).objects.find((o) => o.id === c.id), turn(c));
  assert.deepEqual(parseMapObjects(JSON.parse(JSON.stringify(merged))), merged);
  // A choice can also go against who changed it.
  assert.ok(mergeScenery(theirs, found, { [`object/${b.id}`]: 'mine' }).objects.some((o) => o.id === b.id));
  assert.deepEqual(compareScenery(town, mine, mine), []);
});

test('without the version both began from, every difference asks', () => {
  assert.deepEqual(brief(compareScenery(null, { ...town, objects: [turn(a), b, c, d, ...rest] }, { ...town, objects: town.objects.slice(0, -1) })),
    [`object/${a.id} both`, `object/${town.objects.at(-1)!.id} both`].sort());
  // Of a race too: its objects are not known to be new to either side.
  const placed = { ...race, scenery: { ...town, roads: [], objects: [a] } };
  assert.deepEqual(brief(compareRace(null, placed, { ...placed, scenery: { ...placed.scenery, objects: [] } })), [`object/${a.id} both`]);
});

test('a race: gates, settings and its objects merge, and the order keeps to the gates left', () => {
  const [first, second, ...gates] = race.gates;
  const mine = { ...race, laps: race.laps + 1, gates: [first, turn(second), ...gates], scenery: { ...town, roads: [], objects: [a] } };
  const without = { ...race, gates: race.gates.slice(0, -1), sequence: race.sequence.filter((s) => s.gate !== race.gates.at(-1)!.id), crash: 'restart' as const };
  const reordered = { ...mine, sequence: [race.sequence[0], race.sequence[2], race.sequence[1], ...race.sequence.slice(3)] };
  const found = compareRace(race, mine, without);
  assert.ok(found.every((x) => x.by !== 'both'), brief(found).join());
  const merged = parseTrack(JSON.parse(JSON.stringify(mergeRace(mine, without, found, {}))));
  assert.deepEqual([merged.laps, merged.crash, merged.gates.length, merged.gates[1].heading], [race.laps + 1, 'restart', race.gates.length - 1, turn(second).heading]);
  assert.equal(merged.scenery!.objects.filter((o) => o.id === a.id).length, 1);
  const both = compareRace(race, reordered, without);
  assert.deepEqual(both.filter((x) => x.by === 'both').map((x) => x.key), ['field/sequence']);
  const order = mergeRace(reordered, without, both, { 'field/sequence': 'mine' }).sequence.map((s) => s.gate);
  assert.deepEqual([order.length, order[1]], [race.gates.length - 1, race.sequence[2].gate]);
});
