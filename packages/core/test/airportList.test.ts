import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packAirport, packNavaid, searchAirports, type AirportList } from '../src/airportList.ts';
import type { BasicAirportSpec } from '../src/place.ts';

const zurich: BasicAirportSpec = {
  code: 'LSZH', slug: 'lszh', name: 'Zürich Airport', city: 'Zürich', country: 'CH', lat: 47.458056, lon: 8.548056, elevation_m: 432,
  magVar_deg: 3, frequencies: [{ type: 'TWR', mhz: 118.1 }],
  runways: [
    { id: '16/34', length_m: 3700.3, width_m: 60, surface: 'CON', edgeLights: 'MED', ends: [
      { id: '16', lat: 47.4757, lon: 8.5361, displacedThreshold_m: null }, { id: '34', lat: 47.4456, lon: 8.5565, displacedThreshold_m: 470, reil: true }] },
    { id: 'H1', length_m: null, width_m: null, surface: null, ends: [{ id: 'H1', lat: null, lon: null, displacedThreshold_m: null }] },
  ],
};
const field = (code: string, name: string, city = ''): BasicAirportSpec => ({ code, slug: '', name, city, lat: 0, lon: 0, elevation_m: 0, runways: [] });
const list: AirportList = {
  airports: [packAirport(zurich, ['LSZH', 'ZRH', '']), packAirport(field('KZUR', 'Zurich Field'), []), packAirport(field('AB-12', 'Farm', 'New Zurich'), [])],
  navaids: [packNavaid({ ident: 'KLO', name: 'Kloten', type: 'VOR-DME', lat: 47.4572, lon: 8.5455, mhz: 114.85 }), packNavaid({ ident: 'FAR', name: 'Far', type: 'NDB', lat: 0.9, lon: 0, khz: 300 })],
};

test('an airport comes back from the list as it went in, to a metre, with the radio aids near it', () => {
  const [found] = searchAirports(list, 'lszh');
  assert.equal(found.slug, 'lszh');
  assert.deepEqual([found.magVar_deg, found.frequencies, found.navaids?.map((n) => [n.ident, n.mhz])], [3, zurich.frequencies, [['KLO', 114.85]]]);
  const [long, pad] = found.runways;
  assert.deepEqual([long.id, long.length_m, long.width_m, long.surface, long.edgeLights], ['16/34', 3700, 60, 'CON', 'MED']);
  assert.ok(long.ends.every((e, i) => Math.abs(e.lat! - zurich.runways[0].ends[i].lat!) < 1.1e-5 && Math.abs(e.lon! - zurich.runways[0].ends[i].lon!) < 1.1e-5));
  assert.deepEqual([long.ends[1].id, long.ends[1].displacedThreshold_m, long.ends[1].reil], ['34', 470, true]);
  assert.deepEqual(pad.ends, [{ id: 'H1', lat: null, lon: null, displacedThreshold_m: null }]);
});

test('airports are found by code, name and city, in that order, with or without accents', () => {
  const codes = (q: string) => searchAirports(list, q).map((a) => a.code);
  assert.deepEqual(codes('zurich'), ['LSZH', 'KZUR', 'AB-12']);
  assert.deepEqual(codes('Zürich'), ['LSZH', 'KZUR', 'AB-12']);
  assert.deepEqual(codes('zrh'), ['LSZH']);
  assert.deepEqual(codes('kz'), ['KZUR']);
  assert.deepEqual(codes('z'), []);
  assert.equal(searchAirports(list, 'ab-12')[0].slug, 'ab-12');
});
