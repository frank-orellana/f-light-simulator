import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { CityBuilding } from '../src/cityModels.ts';
import { DeckTops, followRoads, hasRoad, ON, roadOf, type Road } from '../src/deckRoads.ts';

type Line = [number, number][];
/** A level deck from x0 to x1, 20 m wide round z, its top so high. */
const deck = (x0: number, x1: number, y: number, z = 0, more: Partial<CityBuilding> = {}): CityBuilding => ({
  points: new Float32Array([x0, y, z - 10, x0, y, z + 10, x1, y, z + 10, x1, y, z - 10]), faces: [{ corners: [0, 2, 1, 0, 3, 2] }], own: 1, facade: 'plain', roof: [146, 144, 140], sea: true, ...more,
} as unknown as CityBuilding);
function run(decks: CityBuilding[], lines: { points: Line; bridge?: true }[], ground: (x: number, z: number) => number): Road[] {
  const tops = new DeckTops(), roads = lines.map((l) => roadOf(l));
  for (const d of decks) tops.add(d, 0, 0, 0);
  followRoads(roads, tops, ground);
  return roads;
}
const at = (road: Road, x: number) => road.places.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));

test('a road goes on over a deck, and on a bank over the dip at its end', () => {
  // The deck ends at 50; the ground is 1 m under it there and comes up to it by 70.
  const ground = (x: number) => (x < 50 ? -5 : Math.min(0, -1 + (x - 50) / 20));
  const [over, on] = run([deck(0, 50, 0)], [{ points: [[0, 0], [40, 0]], bridge: true }, { points: [[40, 0], [120, 0]] }], ground);
  assert.ok(over.follows && on.follows);
  assert.equal(at(over, 20).on, ON.deck);
  assert.equal(at(on, 48).on, ON.deck, 'the deck goes on past what the map calls a bridge');
  const bank = on.places.filter((p) => p.on === ON.bank);
  assert.ok(bank.length);
  for (const p of bank) assert.ok(p.y > ground(p.x) && p.y <= 0, `${p.x}: ${p.y}`);
  assert.equal(at(on, 100).on, ON.ground);
});

test('no bank goes down where a deck is missing', () => {
  const [, on] = run([deck(0, 50, 20)], [{ points: [[0, 0], [50, 0]], bridge: true }, { points: [[50, 0], [200, 0]] }], () => 0);
  assert.equal(at(on, 100).on, ON.ground);
  assert.ok(!on.places.some((p) => p.on === ON.bank));
});

test('a road under a bridge stays on the ground', () => {
  const [over, under] = run([deck(0, 100, 8)], [{ points: [[0, 0], [100, 0]], bridge: true }, { points: [[50, -80], [50, 80]] }], () => 0);
  assert.equal(at(over, 50).on, ON.deck);
  assert.ok(under.places.every((p) => p.on !== ON.deck));
});

test('of two decks over each other each road keeps to its own, and is nowhere where that is missing', () => {
  // Two levels from 40 on; before that the upper road is alone on its deck, and the lower one too on another's side.
  const decks = [deck(0, 100, 12), deck(40, 140, 6)], ground = () => -10;
  const [upper, lower] = run(decks, [{ points: [[0, 0], [100, 0]], bridge: true }, { points: [[140, 0], [40, 0]], bridge: true }], ground);
  assert.ok(upper.places.every((p) => p.on === ON.deck && p.y === 12));
  assert.ok(lower.places.every((p) => p.on === ON.deck && p.y === 6));
  const [gone] = run([deck(0, 60, 6), deck(60, 100, 20)], [{ points: [[0, 0], [100, 0]], bridge: true }], ground);
  assert.equal(at(gone, 90).on, ON.nothing);
});

test('a deck whose road is drawn already is followed, and not laid on', () => {
  const tops = new DeckTops();
  tops.add(deck(0, 50, 3, 0, { facade: 'lanes' }), 0, 0, 0);
  assert.deepEqual(tops.at(20, 0), [3]);
  assert.ok(!tops.indices.length && !tops.empty);
  assert.ok(tops.isRoad(20, 0, 3) && tops.isRoad(20, 14, 3) && !tops.isRoad(20, 0, 9) && !tops.isRoad(80, 0, 3));
});

test('the roads of the library\'s bridges are known by their colours, and a scan\'s decks are none', () => {
  const models = new URL('../src/data/models/', import.meta.url), look = (hex: string) => ({ facade: 'plain', roof: [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) as [number, number, number] }) as const;
  let bridges = 0;
  for (const file of readdirSync(models)) {
    if (!/^.*(Bridge|Approach|Plaza|Dam|bayBridgeEast)\.json$/.test(file)) continue;
    const { materials } = JSON.parse(readFileSync(new URL(file, models), 'utf8')) as { materials: Record<string, { colour: string }> };
    for (const name of ['asphalt', 'road']) if (materials[name]) { bridges++; assert.ok(hasRoad(look(materials[name].colour)), `${file}: ${materials[name].colour}`); }
  }
  assert.ok(bridges > 11);
  for (const roof of [[146, 144, 140], [112, 112, 114], [124, 123, 120]] as const) assert.ok(!hasRoad({ facade: 'plain', roof }));
});

test('a bridge with a road of its own gets no bank', () => {
  const ground = (x: number) => (x < 50 ? -5 : Math.min(0, -1 + (x - 50) / 20));
  const [road] = run([deck(0, 50, 0, 0, { facade: 'lanes' })], [{ points: [[0, 0], [120, 0]], bridge: true }], ground);
  assert.equal(at(road, 20).on, ON.deck);
  assert.ok(!road.places.some((p) => p.on === ON.bank));
});
