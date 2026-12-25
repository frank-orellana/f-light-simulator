import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldMapFromAirport } from '../src/place.ts';
import {
  createAerowaySurfaceChecker, decodeWorldAeroways, defaultTaxiwayWidth, encodeWorldAeroways,
  type WorldAeroways,
} from '../src/worldAeroways.ts';
import { fieldWorld, touch } from '../src/world.ts';

test('FLWA world aeroways round-trip encodes and decodes taxiways, aprons, helipads and gates', () => {
  const input: WorldAeroways = {
    taxiways: [
      {
        surface: 'asphalt',
        width: 18.5,
        ref: 'N1',
        points: [[-0.05, 0.1], [0.5, 0.5], [1.05, 0.9]],
      },
      {
        surface: 'concrete',
        width: 0,
        ref: '',
        points: [[0.2, 0.8], [0.8, 0.8]],
      },
    ],
    aprons: [
      {
        surface: 'concrete',
        ring: [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4], [0.1, 0.4]],
      },
    ],
    helipads: [{ u: 0.75, v: 0.25, radius: 12.5, ref: 'H1' }],
    gates: [{ u: 0.3, v: 0.35, ref: 'B12', stand: { u: 0.31, v: 0.36, heading: -1, size: 'wide' } }, { u: 0.5, v: 0.5, ref: '' }],
  };

  const encoded = encodeWorldAeroways(input);
  const decoded = decodeWorldAeroways(encoded);

  assert.equal(decoded.taxiways.length, 2);
  assert.equal(decoded.taxiways[0].surface, 'asphalt');
  assert.equal(decoded.taxiways[0].width, 18.5);
  assert.equal(decoded.taxiways[0].ref, 'N1');
  assert.equal(decoded.taxiways[0].points.length, 3);
  assert.ok(Math.abs(decoded.taxiways[0].points[0][0] - (-0.05)) < 1e-3);
  assert.ok(Math.abs(decoded.taxiways[0].points[2][0] - 1.05) < 1e-3);
  assert.equal(decoded.taxiways[1].width, 0);
  assert.equal(decoded.taxiways[1].surface, 'concrete');

  assert.equal(decoded.aprons.length, 1);
  assert.equal(decoded.aprons[0].surface, 'concrete');
  assert.equal(decoded.aprons[0].ring.length, 4);

  assert.equal(decoded.helipads.length, 1);
  assert.equal(decoded.helipads[0].ref, 'H1');
  assert.equal(decoded.helipads[0].radius, 12.5);

  assert.equal(decoded.gates.length, 2);
  assert.equal(decoded.gates[0].ref, 'B12');
  const { stand } = decoded.gates[0];
  assert.equal(stand?.size, 'wide');
  assert.ok(Math.abs(stand!.u - 0.31) < 1e-4 && Math.abs(stand!.v - 0.36) < 1e-4 && Math.abs(stand!.heading - (2 * Math.PI - 1)) < 1e-3);
  assert.equal(decoded.gates[1].stand, undefined);
});

test('FLWA handles empty tiles and rejects invalid headers or truncated payloads', () => {
  const empty = encodeWorldAeroways({ taxiways: [], aprons: [], helipads: [], gates: [] });
  const decoded = decodeWorldAeroways(empty);
  assert.deepEqual(decoded, { taxiways: [], aprons: [], helipads: [], gates: [] });
  assert.throws(() => decodeWorldAeroways(new Uint8Array([0, 1, 2, 3])), /too short/);
  const badMagic = empty.slice();
  badMagic[0] = 0;
  assert.throws(() => decodeWorldAeroways(badMagic), /bad magic/);
  const badVer = empty.slice();
  badVer[4] = 9;
  assert.throws(() => decodeWorldAeroways(badVer), /unsupported version/);
});

test('createAerowaySurfaceChecker hits angled taxiways, concave aprons, margins, and helipads', () => {
  const rect = { x0: 0, z0: 0, x1: 1000, z1: 1000 };
  const data: WorldAeroways = {
    taxiways: [
      { surface: 'asphalt', width: 20, ref: 'A', points: [[0.1, 0.1], [0.5, 0.5]] },
    ],
    aprons: [
      // Concave L-shaped apron in [600..900] x [100..400] with notch at [750..900] x [250..400]
      {
        surface: 'concrete',
        ring: [[0.6, 0.1], [0.9, 0.1], [0.9, 0.25], [0.75, 0.25], [0.75, 0.4], [0.6, 0.4]],
      },
    ],
    helipads: [{ u: 0.2, v: 0.8, radius: 10, ref: 'H1' }],
    gates: [],
  };
  const check = createAerowaySurfaceChecker(data, rect, defaultTaxiwayWidth(45));

  assert.equal(check(300, 300), 'asphalt');
  assert.equal(check(300, 308), 'asphalt'); // ~5.6 m perpendicular (< 10 m half-width)
  assert.equal(check(300, 325), undefined); // ~17.7 m perpendicular (> 10 m half-width)
  assert.equal(check(300, 325, 10), 'asphalt'); // inside 10 m clearance margin

  assert.equal(check(650, 350), 'concrete'); // inside L-arm
  assert.equal(check(850, 150), 'concrete'); // inside base
  assert.equal(check(850, 350), undefined); // inside concave cutout

  assert.equal(check(205, 800), 'concrete'); // inside helipad
  assert.equal(check(225, 800), undefined);
});

test('fieldWorld reports asphalt/concrete rolling surface on streamed aeroway tiles', () => {
  const map = fieldMapFromAirport({
    code: 'KBOS',
    slug: 'kbos',
    name: 'Boston Logan',
    lat: 42.3656,
    lon: -71.0096,
    elevation_m: 6,
    runways: [],
  });
  const rect = { x0: -500, z0: -500, x1: 500, z1: 500 };
  const checker = createAerowaySurfaceChecker({
    taxiways: [{ surface: 'asphalt', width: 20, ref: 'N', points: [[0.6, 0.5], [0.9, 0.5]] }], // x in [100..400], z = 0
    aprons: [{ surface: 'concrete', ring: [[0.6, 0.7], [0.8, 0.7], [0.8, 0.9], [0.6, 0.9]] }], // x in [100..300], z in [200..400]
    helipads: [],
    gates: [],
  }, rect, 20);
  map.world!.setSurface('14/4960/6059', checker);
  assert.equal(map.world!.surfaceRevision('14/4960/6059'), 1);

  const world = fieldWorld(map);
  const hit = touch();
  world.touchAt([250, -0.05, 0], hit);
  assert.equal(hit.surface, 'asphalt');

  world.touchAt([200, -0.05, 300], hit);
  assert.equal(hit.surface, 'concrete');

  world.touchAt([-300, -0.05, -300], hit);
  assert.equal(hit.surface, 'grass');
});
