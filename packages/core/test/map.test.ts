import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceFromStart, heightAt, insideField, TEST_FIELD as map } from '../src/map.ts';
import { ComponentAirplane } from '../src/airplane.ts';
import { CADET } from '../src/aircraft.ts';
import { FlightSession } from '../src/session.ts';

test('the field is flat inside, with hills only beyond the perimeter', () => {
  for (const [x, z] of [[0, 0], [500, 500], [-640, 0], [0, 640]]) assert.equal(heightAt(map, x, z), 0);
  const far = [[1100, 0], [0, -1100], [900, 900]].map(([x, z]) => heightAt(map, x, z));
  assert.ok(far.every((h) => h > 0 && h <= map.hills.height));
  assert.ok(insideField(map, 499, -499));
  assert.equal(insideField(map, 501, 0), false);
});

test('aircraft start on the map start, and distance is measured from there', () => {
  const s = new FlightSession(map, new ComponentAirplane(CADET)).aircraft.state;
  assert.equal(distanceFromStart(map, s.position), 0);
  assert.equal(distanceFromStart(map, [30, 50, map.start[2] + 40]), 50); // horizontal only
});

test('trees are the same every time and keep clear of the runway', () => {
  assert.ok(map.trees.length > 150);
  assert.ok(map.trees.every((t) => !(Math.abs(t.x) < 30 && Math.abs(t.z) < 160)));
  assert.ok(map.trees.some((t) => insideField(map, t.x, t.z)));
});
