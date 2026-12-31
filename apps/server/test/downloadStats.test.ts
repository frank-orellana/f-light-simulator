import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TelemetryEvent } from '@f-light/core/telemetry';
import { flightRows, kindRows, loadRows } from '../scripts/downloadStats.ts';

const MB = 1e6, from = { build: 'web', version: '0.2.0' };
type Load = Extract<TelemetryEvent, { type: 'download' }>;
const load = (seconds: number, more: Partial<Load> = {}): Load => ({
  type: 'download', at: 1, until: 'map', map: 'kbos', first: true, seconds,
  downloads: { seconds: 2, kinds: { photo: { files: 2, bytes: 6 * MB }, code: { files: 1, bytes: 2 * MB } }, firstByte: 40 }, ...more,
});

test('waits are grouped by build, map and whether the files were here; median and slowest tenth', () => {
  const kept = load(1, { downloads: { seconds: 0, kinds: {}, cached: { files: 9, bytes: 8 * MB }, failed: 2, retried: 1 } });
  const sent = [...Array.from({ length: 10 }, (_, i) => load(i + 1)), kept, load(1, { first: false }), load(3, { until: 'menu', map: undefined })].map((event) => ({ ...from, event }));
  const rows = loadRows(sent, 'map');
  assert.deepEqual(rows.map((r) => [r.map, r.load, r.loads]), [['kbos', 'new', 10], ['kbos', 'kept', 1], ['kbos', 'again', 1]]);
  assert.equal(rows[0].seconds, '5.0 / 10');
  assert.equal(rows[0].MB, '8.0 / 8.0');
  assert.equal(rows[0]['MB/s'], '4.0 / 4.0');
  assert.deepEqual([rows[1]['MB kept'], rows[1]['MB/s'], rows[1].failed, rows[1]['tried again']], ['8.0 / 8.0', '-', 2, 1]);
  assert.deepEqual(loadRows(sent, 'menu').map((r) => [r.load, 'map' in r]), [['first visit', false]]);
});

test('flights: MB a minute without what is fetched for later; and which files the MB are', () => {
  const event: Extract<TelemetryEvent, { type: 'performance' }> = {
    type: 'performance', at: 1, seconds: 120, fps: { avg: 60, min: 50, max: 61 }, slow: 0, preset: 'high', autoPreset: true, radioScreen: 0,
    width: 1, height: 1, map: 'kbos', downloads: { seconds: 4, kinds: { photo: { files: 4, bytes: 10 * MB }, later: { files: 3, bytes: 30 * MB } } },
  };
  const flights = [{ ...from, event }, { ...from, event: { ...event, downloads: undefined } }];
  const [row, ...others] = flightRows(flights);
  assert.equal(others.length, 0);
  assert.deepEqual([row.minutes, row['MB a minute'], row['MB for later']], [2, '5.0', '30']);
  assert.deepEqual(kindRows([{ ...from, event: load(1) }], flights), [
    { what: 'flight kbos', kind: 'later', MB: '30.00', files: '3.0', share: '75%' }, { what: 'flight kbos', kind: 'photo', MB: '10.00', files: '4.0', share: '25%' },
    { what: 'map kbos, new', kind: 'photo', MB: '6.00', files: '2.0', share: '75%' }, { what: 'map kbos, new', kind: 'code', MB: '2.00', files: '1.0', share: '25%' },
  ]);
});
