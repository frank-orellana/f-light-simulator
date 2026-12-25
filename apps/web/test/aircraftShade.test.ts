import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { fromShadow } from '../src/render/aircraftShade.ts';

test('The aircraft\'s shadow is near what lies down the sunlight, not up it or beside it', () => {
  const at = new Vector3(100, 200, 0), slanted = new Vector3(1, -1, 0); // falls on the ground at x = 300
  assert.ok(fromShadow(at, slanted, 300, 0, 0, 10) < 0);
  assert.ok(Math.abs(fromShadow(at, slanted, 300, 0, 50, 10) - 40) < 1e-9);
  assert.ok(Math.abs(fromShadow(at, slanted, 0, 300, 0, 10) - (Math.hypot(100, 100) - 10)) < 1e-9);
  assert.ok(Math.abs(fromShadow(at, new Vector3(5, -5, 0), 300, 0, 50, 10) - 40) < 1e-9, 'however long the direction is');
});
