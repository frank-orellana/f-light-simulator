// The map a benchmark's scenes are on (benchScenes.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapOfScenes } from '../src/dev/benchScenes.ts';

test('a scene of another map brings its map along; the usual ones need none', () => {
  assert.equal(mapOfScenes(['crissyField', 'bayBridge']), 'ksfo');
  assert.equal(mapOfScenes(['flight', 'ground']), undefined);
  assert.equal(mapOfScenes(['crissyField'], 'ksfo'), 'ksfo');
  assert.equal(mapOfScenes(['woods'], 'marshfield'), 'marshfield');
  assert.equal(mapOfScenes(['chase'], 'kowd'), 'kowd'); // no scenes of its own
});

test('scenes of two maps, of another than asked for, or unknown: says which', () => {
  assert.throws(() => mapOfScenes(['crissyField', 'zakimBridge']), /zakimBridge is on --map kbos, and this run is on ksfo/);
  assert.throws(() => mapOfScenes(['crissyField'], 'kbos'), /crissyField is on --map ksfo/);
  assert.throws(() => mapOfScenes(['flight', 'crissyField']), /crissyField is on --map ksfo, and this run is on the usual map/);
  assert.throws(() => mapOfScenes(['crisyField']), /No scene crisyField; there are chase/);
});
