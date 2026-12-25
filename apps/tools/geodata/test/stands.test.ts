import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gateStands, type StandGround } from '../src/place/stands.ts';

// A terminal 200 m long, its wall at z = 0, the apron north of it and a street behind.
const ground: StandGround = {
  gates: [[50, 0], [150, 0]],
  buildings: [[[0, -30], [200, -30], [200, 0], [0, 0]]],
  taxiways: [[[-200, 110], [400, 110]]],
  aprons: [[[-20, 0], [220, 0], [220, 90], [-20, 90]]],
  streets: [[[-200, -45], [400, -45]]],
  within: { x0: -300, z0: -300, x1: 500, z1: 300 },
};

test('an airliner stands at its gate, nose to the wall, on the apron', () => {
  const [a, b] = gateStands({ ...ground, gates: [[50, 0], [150, -2]] });
  assert.ok(a && b);
  assert.ok(Math.abs(Math.sin(a.heading)) < 1e-6 && Math.cos(a.heading) < -0.99, 'its nose points south');
  assert.ok(Math.abs(a.x - 50) < 0.1 && a.z > 25 && a.z < 45);
  assert.equal(a.size, 'wide', 'the next gate is far off');
});

test('gates close together: smaller aircraft, none over another; no room, none', () => {
  const stands = gateStands({ ...ground, gates: [[60, 0], [95, 0], [100, 0], [130, 0]] });
  const there = stands.filter((s) => s !== undefined);
  assert.ok(there.length >= 2 && there.length < 4 && there.every((s) => s.size !== 'wide'));
  for (const p of there) for (const q of there) assert.ok(p === q || Math.hypot(p.x - q.x, p.z - q.z) > 29);
  const other = [[0, 20], [200, 20], [200, 40], [0, 40]] as const;
  assert.deepEqual(gateStands({ ...ground, buildings: [...ground.buildings, other], aprons: [[[-20, 0], [220, 0], [220, 20], [-20, 20]]], gates: [[100, 0]] }), [undefined]);
});

test('not on a street, a taxiway, or past the edge of the tile', () => {
  const at = (g: Partial<StandGround>) => gateStands({ ...ground, gates: [[100, 0]], ...g })[0];
  assert.ok(at({}));
  assert.equal(at({ streets: [[[-200, 20], [400, 20]]] }), undefined);
  assert.equal(at({ taxiways: [[[-200, 30], [400, 30]]] }), undefined);
  assert.equal(at({ within: { x0: -300, z0: -300, x1: 95, z1: 300 } }), undefined);
});

test('not in a passenger bridge that a scan has', () => {
  const at = (bridges: StandGround['bridges']) => gateStands({ ...ground, gates: [[100, 0]], bridges })[0];
  const bare = at([])!, moved = at([[[98, 0], [102, 0], [102, 18], [98, 18]]]);
  assert.ok(Math.abs(bare.x - 100) < 0.1);
  assert.ok(moved && Math.abs(moved.x - 100) > 4, 'it stands beside it');
  assert.equal(at([[[80, 12], [120, 12], [120, 16], [80, 16]]]), undefined, 'none where the bridge is in the way everywhere');
});
