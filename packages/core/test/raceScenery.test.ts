import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trackToJson } from '../src/editor/trackJson.ts';
import '../src/model/models.ts'; // every built-in model in the catalogue
import { testTrackHash, readTestTrackHash } from '../src/editor/testRun.ts';
import { parseTrack, parseTrackDraft } from '../src/race/track.ts';
import { raceMap } from '../src/race/scenery.ts';
import objects from '../src/data/maps/town/objects.json' with { type: 'json' };
import { parseMapObjects } from '../src/props.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import { mapStructures } from '../src/world.ts';
import course from '../src/data/tracks/town-strip-loop.json' with { type: 'json' };

const town = { ...TOWN_AIRFIELD, objects: parseMapObjects(objects) };
const scenery = { version: 1, map: town.id, roads: [], objects: [
  { id: 'barrier', kind: 'tyreWall', position: [23, 0, 10], heading: 0 },
] };
test('race scenery survives draft, release and Test Fly and only adds solids to this race', () => {
  const draft = parseTrackDraft({ ...course, scenery });
  const saved = parseTrack(JSON.parse(trackToJson(draft)));
  const track = parseTrack(readTestTrackHash(testTrackHash(saved)));
  assert.deepEqual(track.scenery, scenery);
  const before = mapStructures(town);
  const during = raceMap(town, track);
  assert.equal(during.objects!.objects.length, town.objects!.objects.length + 1);
  assert.deepEqual(during.objects!.roads, town.objects!.roads);
  assert.ok(mapStructures(during).length > before.length);
  assert.equal(raceMap(town, parseTrack(course)), town);
  assert.equal(raceMap(town), town);
  assert.deepEqual(mapStructures(town), before);
  assert.equal(raceMap({ ...town, id: 'elsewhere' }, track).objects, town.objects);
});

test('refuse misplaced or invalid race scenery', () => {
  assert.throws(() => parseTrack({ ...course, scenery: { ...scenery, map: 'elsewhere' } }), /scenery.map/);
  assert.throws(() => parseTrackDraft({ ...course, scenery: { ...scenery, objects: [{}] } }), /objects/);
});
