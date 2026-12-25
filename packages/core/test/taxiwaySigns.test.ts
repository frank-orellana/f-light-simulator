import assert from 'node:assert/strict';
import test from 'node:test';
import type { Structure } from '../src/map.ts';
import { taxiwaySigns, type SignGround } from '../src/taxiwaySigns.ts';

// A runway from south to north, 1800 m; taxiway A along it 100 m to its east, B from A to the runway.
const runway: Structure = {
  kind: 'runway', x: 0, z: 0, width: 45, length: 1800, top: 0.05, surface: 'asphalt', heading: 0,
  runway: { id: '01/19', ends: [{ id: '01', displacedThreshold_m: 0 }, { id: '19', displacedThreshold_m: 0 }] },
};
const ground: SignGround = {
  runways: [runway], aprons: [], within: { x0: -1000, z0: -1000, x1: 1000, z1: 1000 },
  taxiways: [{ ref: 'A', half: 11, points: [[100, -800], [100, 800]] }, { ref: 'B', half: 11, points: [[100, 0], [0, 0]] }],
};
const says = (g: Partial<SignGround> = {}) => taxiwaySigns({ ...ground, ...g });
const texts = (g?: Partial<SignGround>) => says(g).signs.map((s) => s.panels.map((p) => p.text).join(' '));

test('a taxiway to a runway has one bar across it, and a sign on its left that says which runway', () => {
  const { bars, signs } = says();
  assert.equal(bars.length, 1);
  assert.ok(Math.abs(bars[0].x - 76) < 0.5 && Math.abs(bars[0].z) < 0.1, `${bars[0].x}`);
  assert.ok(Math.abs(bars[0].heading + Math.PI / 2) < 0.01, 'towards the runway: west');
  const sign = signs.find((s) => s.panels.some((p) => p.kind === 'runway'))!;
  // Coming west, the runway's south end (01) is on the left, and so is the sign.
  assert.deepEqual(sign.panels.map((p) => p.text), ['B', '01-19']);
  assert.ok(sign.z < -11);
  assert.ok(Math.sin(sign.heading) > 0.99, 'it faces who comes');
});

test('the bar is there too where the way goes on in another line, or past the next tile', () => {
  const cut = [ground.taxiways[0], { ref: 'B', half: 11, points: [[100, 0], [50, 0]] }, { ref: '', half: 11, points: [[50, 0], [0, 0]] }] as const;
  assert.equal(says({ taxiways: cut }).bars.length, 1);
  assert.equal(says({ taxiways: cut.slice(0, 2) }).bars.length, 0, 'it never comes to the runway');
  assert.equal(says({ taxiways: cut.slice(0, 2), within: { ...ground.within, x0: 50 } }).bars.length, 1);
});

test('a taxiway close along the runway has no bars; those between are nearer the runway', () => {
  const close = [{ ref: 'A', half: 7, points: [[60, -800], [60, 800]] }, { ref: 'B', half: 7, points: [[60, 0], [0, 0]] }] as const;
  const { bars } = says({ taxiways: close });
  assert.equal(bars.length, 1);
  assert.ok(bars[0].x > 30 && bars[0].x < 50, `${bars[0].x}`);
});

test('at the end of a runway the sign has only that end', () => {
  assert.ok(texts({ taxiways: [{ ref: 'B', half: 11, points: [[100, -880], [0, -880]] }] }).includes('B 01'));
});

test('before a crossing: where one is, and where the others go', () => {
  const cross = [{ ref: 'C', half: 9, points: [[500, -200], [500, 200]] }, { ref: 'Taxiway D', half: 9, points: [[400, 0], [600, 0]] }] as const;
  const { signs } = says({ runways: [], taxiways: cross });
  assert.equal(signs.length, 4);
  // Going north on C.
  const north = signs.find((s) => Math.cos(s.heading) < -0.99)!;
  assert.ok(north.x < 491 && north.z < -20);
  assert.deepEqual(north.panels.map((p) => p.text), ['←D', 'C', 'D→']);
});

test('no sign on pavement', () => {
  assert.deepEqual(texts({ aprons: [[[-500, -500], [500, -500], [500, 500], [-500, 500]]] }), []);
});
