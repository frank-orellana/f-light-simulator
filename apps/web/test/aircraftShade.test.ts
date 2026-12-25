import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Plane } from '@babylonjs/core/Maths/math.plane.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { fromShadow, isSpotSeen } from '../src/render/aircraftShade.ts';

test('The aircraft\'s shadow is near what lies down the sunlight, not up it or beside it', () => {
  const at = new Vector3(100, 200, 0), slanted = new Vector3(1, -1, 0); // falls on the ground at x = 300
  assert.ok(fromShadow(at, slanted, 300, 0, 0, 10) < 0);
  assert.ok(Math.abs(fromShadow(at, slanted, 300, 0, 50, 10) - 40) < 1e-9);
  assert.ok(Math.abs(fromShadow(at, slanted, 0, 300, 0, 10) - (Math.hypot(100, 100) - 10)) < 1e-9);
  assert.ok(Math.abs(fromShadow(at, new Vector3(5, -5, 0), 300, 0, 50, 10) - 40) < 1e-9, 'however long the direction is');
});

test('The shadow is seen where it falls on a mesh, not where the aircraft is', () => {
  const at = new Vector3(0, 200, 0), slanted = new Vector3(1, -1, 0); // on ground at 0: x = 200
  const box = (low: number, high: number) => ({ getBoundingInfo: () => ({ boundingBox: { minimumWorld: new Vector3(-1000, low, -1000), maximumWorld: new Vector3(1000, high, 1000) } }) }) as unknown as AbstractMesh;
  const west = [new Plane(-1, 0, 0, 100)], east = [new Plane(1, 0, 0, -100)]; // in sight: x under 100, over 100
  assert.ok(isSpotSeen(at, slanted, box(0, 0), east) && !isSpotSeen(at, slanted, box(0, 0), west));
  assert.ok(isSpotSeen(at, slanted, box(0, 190), west), 'a tower shows it higher up, nearer to the aircraft');
});
