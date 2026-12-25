import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bboxErrors, checkSourceEdit, testPoint } from '../src/sourceEdit.ts';

test('an edit returns only the fields it was given', () => {
  const r = checkSourceEdit({ verified_on: '2026-12-15', notes: '  checked the terms page ' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.fields, { verified_on: '2026-12-15', notes: 'checked the terms page' });
});

test('a verification date must be a real day', () => {
  assert.equal(checkSourceEdit({ verified_on: '2026-02-30' }).errors.length, 1);
  assert.equal(checkSourceEdit({ verified_on: '15/12/2026' }).errors.length, 1);
  assert.deepEqual(checkSourceEdit({ verified_on: '' }).fields, { verified_on: null });
});

test('custom bounding boxes are checked', () => {
  assert.deepEqual(bboxErrors('-71.2,42.2,-70.9,42.5; -72 41 -71 42'), []);
  assert.ok(bboxErrors('10,5,2,8').length);
  assert.ok(bboxErrors('1,2,3').length);
  assert.ok(bboxErrors('-200,0,10,10').length);
  assert.equal(checkSourceEdit({ sample_bbox: '' }).fields.sample_bbox, null);
});

test('a new source needs an id, a name, a type and a tile URL with {z}, {x} and {y}', () => {
  assert.equal(checkSourceEdit({}, true).errors.length, 3);
  const bad = checkSourceEdit({ id: 'a-b', name: 'A', sample_type: 'xyz', sample_url: 'https://e.com/tiles' }, true);
  assert.deepEqual(bad.errors, ['Tile URL needs {z}, {x} and {y}, or {bbox}.']);
  const wms = checkSourceEdit({ id: 'a-b', name: 'A', sample_type: 'wms', sample_url: 'https://e.com/wms' }, true);
  assert.deepEqual(wms.errors, []);
  assert.equal(checkSourceEdit({ id: 'Bad Id', name: 'A', sample_type: 'xyz', sample_url: 'https://e.com/{z}/{x}/{y}' }, true).errors.length, 1);
});

test('the test point is the saved one, else the middle of the first box', () => {
  assert.deepEqual(testPoint({ sample_lat: 1, sample_lon: 2 } as never, null), { lat: 1, lon: 2 });
  assert.deepEqual(testPoint({} as never, [[-72, 41, -70, 43]]), { lat: 42, lon: -71 });
});
