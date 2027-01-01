import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanFranciscoWalls } from '../src/place/cityWalls.ts';
import { finished, mostSaid, parcelFinder } from '../src/place/wallRecords.ts';
import { finishOf, washingtonWalls } from '../src/place/washingtonRecords.ts';

const LOTS = [0, 1, 2, 3, 4, 5, 6, 7];
/** The kinds of wall that buildings alike get, by their numbers. */
const kinds = (look: (lot: number) => { facade: string }) => [...new Set(LOTS.map((lot) => look(lot).facade))].sort();

test('records: what most of a parcel\'s say; one without a finish still tells its year', () => {
  const walls = mostSaid([
    { id: '0069 0219', finish: 'Brick', year: 1900 }, { id: '0069 0219', finish: 'Wood', year: 1900 }, { id: '0069 0219', finish: 'Brick', year: 1900 },
    { id: '0342 0059', finish: '', year: 2007 }, { id: '0001 0001', finish: '', year: 0 },
  ]);
  assert.deepEqual([...walls], [['0069 0219', { finish: 'Brick', year: 1900 }], ['0342 0059', { finish: '', year: 2007 }]]);
});

test('records of land with many buildings: a finish that too few of them share tells nothing of any', () => {
  const of = (...finishes: string[]) => mostSaid(finishes.map((finish) => ({ id: 'a', finish, year: 1975 })), 0.5).get('a');
  assert.deepEqual(of('Brick', 'Concrete', ''), { finish: '', year: 1975 }); // the National Gallery's land
  assert.equal(of('Brick', '')?.finish, 'Brick');
  assert.equal(of('Brick', 'Brick', 'Stone')?.finish, 'Brick');
});

test('Washington\'s words for walls: each that its records have', () => {
  const kind = (said: string | null) => finished(finishOf(said), 12)?.[0];
  for (const said of ['Common Brick', 'Face Brick', 'Brick', 'Brick Veneer', 'Brick/Siding', 'Brick/Stucco', 'Brick/Stone']) assert.equal(kind(said), 'brick', said);
  for (const said of ['Vinyl Siding', 'Wood Siding', 'Metal Siding', 'Asphalt Siding', 'Shingle', 'Aluminum', 'Hardboard', 'Plywood', 'Rustic Log']) assert.equal(kind(said), 'boards', said);
  for (const said of ['Stone', 'Stone Veneer', 'Stone/Siding', 'Stone/Stucco', 'Stucco', 'Stucco Block', 'SPlaster', 'Adobe', 'Concrete', 'Concrete Block']) assert.equal(kind(said), 'office', said);
  for (const said of ['Typical', 'No Data', '', null]) assert.equal(kind(said), undefined, String(said));
});

test('Washington: walls as recorded; without a record what is large is stone, never glass', () => {
  assert.deepEqual(kinds((lot) => washingtonWalls({ finish: 'Brick', year: 1890 }, 40, 1500, lot)), ['brick']);
  assert.deepEqual(kinds((lot) => washingtonWalls(undefined, 40, 5000, lot)), ['office']);
  assert.deepEqual(kinds((lot) => washingtonWalls({ finish: '', year: 1932 }, 30, 5000, lot)), ['office']);
  assert.deepEqual(kinds((lot) => washingtonWalls({ finish: 'Wood', year: 1887 }, 40, 5000, lot)), ['office']); // no boards so high
  assert.deepEqual(kinds((lot) => washingtonWalls({ finish: '', year: 2007 }, 40, 2000, lot)), ['glass', 'office']);
  assert.deepEqual(kinds((lot) => washingtonWalls(undefined, 9, 120, lot)), ['brick']);
  assert.deepEqual(kinds((lot) => washingtonWalls({ finish: 'Brick', year: 1890 }, 3, 30, lot)), ['plain']);
  assert.equal(washingtonWalls({ finish: 'Brick', year: 1958 }, 44, 24574, 76244).facade, 'office'); // the Dirksen building is of marble
});

test('San Francisco: no glass before there was any, houses of wood while they were built so', () => {
  assert.deepEqual(kinds((lot) => sanFranciscoWalls(120, 1500, lot, 1927)), ['office']);
  assert.deepEqual(kinds((lot) => sanFranciscoWalls(120, 1500, lot, 1985)), ['glass', 'office']);
  assert.deepEqual(kinds((lot) => sanFranciscoWalls(120, 1500, lot)), ['glass', 'office']);
  assert.deepEqual(kinds((lot) => sanFranciscoWalls(11, 150, lot, 1895)), ['boards']);
  assert.deepEqual(kinds((lot) => sanFranciscoWalls(11, 150, lot, 1941)), ['office']);
  assert.deepEqual(kinds((lot) => sanFranciscoWalls(11, 150, lot)), ['boards', 'office']);
});

test('the land under a place: the smallest piece first, none in a hole', () => {
  const square = (x: number, y: number, half: number): [number, number][] => [[x - half, y - half], [x + half, y - half], [x + half, y + half], [x - half, y + half]];
  const at = parcelFinder([{ id: 'block', rings: [square(0, 0, 10), square(5, 5, 1)] }, { id: 'lot', rings: [square(0, 0, 2)] }, { id: 'bare', rings: [] }]);
  assert.deepEqual(at(0, 1), ['lot', 'block']);
  assert.deepEqual(at(-8, 8), ['block']);
  assert.deepEqual(at(5, 5), []);
  assert.deepEqual(at(20, 0), []);
});
