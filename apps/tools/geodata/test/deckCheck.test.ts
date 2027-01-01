import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkDecks, type DeckFault } from '../src/place/deckCheck.ts';
import { otherSides } from '../src/place/decks.ts';
import { emptyCover, encodeCityTile, tileBounds, type CityBuilding } from '../src/place/simCore.ts';
import { Faces } from '../src/place/faces.ts';
import type { Solid } from '../src/place/solid.ts';

/** x east, y up, z north; the sides a box has: all but those named. */
type Side = 'top' | 'under' | 'west' | 'east' | 'south' | 'north';
function box([x0, x1]: [number, number], [y0, y1]: [number, number], [z0, z1]: [number, number], ...without: Side[]): Solid {
  const points: Solid['points'] = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
  const sides: Record<Side, [number, number, number, number]> = { top: [4, 5, 6, 7], under: [3, 2, 1, 0], south: [0, 1, 5, 4], east: [1, 2, 6, 5], north: [2, 3, 7, 6], west: [3, 0, 4, 7] };
  return { points, triangles: (Object.keys(sides) as Side[]).filter((s) => !without.includes(s)).flatMap((s) => { const [a, b, c, d] = sides[s]; return [[a, b, c], [a, c, d]] as [number, number, number][]; }) };
}
const whole = (...all: Solid[]): Solid => all.reduce((s, o) => ({ points: [...s.points, ...o.points], triangles: [...s.triangles, ...o.triangles.map(([a, b, c]) => [a + s.points.length, b + s.points.length, c + s.points.length] as [number, number, number])] }));

const TILE = { z: 14, x: 4958, y: 6058 }, middle = tileBounds(TILE);
/** What the check says of things in the middle of a tile without ground, so all of it is over water. apart: a building of its own, a few cm from the others' place. */
function check(...all: (Solid & { sea?: boolean; apart?: boolean })[]) {
  const buildings = all.map(({ points, triangles, sea = true, apart }): CityBuilding => ({
    u: apart ? 0.50002 : 0.5, v: 0.5, tall: 20, facade: 'plain', wall: [1, 1, 1], roof: [1, 1, 1], ...(sea ? { sea } : {}), points: points.flat(),
    faces: [{ corners: triangles.flat(), start: 0, length: 0 }], large: 1, own: 1,
  }));
  const bytes = encodeCityTile({ cover: emptyCover(), buildings });
  return checkDecks(TILE, (kind, t) => (kind === 'city' && t.x === TILE.x && t.y === TILE.y ? bytes : undefined));
}
const kinds = (faults: DeckFault[]) => faults.map((f) => f.kind);
const closed = (s: Solid): Solid => ({ points: s.points, triangles: [...s.triangles, ...otherSides(s)] });

const deck = box([0, 60], [10, 11.6], [0, 10]);

test('a whole deck, its piers, its abutment and the wall of its ramp are no faults', () => {
  const pier = box([28, 32], [0, 10], [3, 7], 'under'), abutment = box([-10, 0], [0, 11.6], [0, 10], 'under');
  const { faults, area } = check(whole(deck, pier, abutment));
  assert.deepEqual(faults, []);
  assert.ok(Math.abs(area - 60 * 10 - 4 * 4 - 10 * 10) < 1, `${area} m²`);
});

test('a deck without its underside is solid air, with its place and heights; and no more once it has one', () => {
  const bare = box([0, 30], [10, 11.6], [0, 10], 'under'), { faults: [fault, ...more] } = check(whole(bare, box([30, 60], [10, 11.6], [0, 10], 'west')));
  assert.deepEqual([fault.kind, more.length], ['solid', 0]);
  assert.ok(Math.abs(fault.area - 300) < 1 && fault.from === 0 && Math.abs(fault.to - 11.6) < 0.05, JSON.stringify(fault));
  assert.ok(Math.abs(fault.lat - (middle.south + middle.north) / 2) < 1e-3 && Math.abs(fault.lon - (middle.west + middle.east) / 2) < 1e-3);
  assert.deepEqual(check(closed(bare)).faults, []);
});

test('a strut of which only the upper side is drawn is solid down to the water, until it gets a lower one', () => {
  // Leaning, 60 cm wide, as the trusses of Boston's bridges have them.
  const strut: Solid = { points: [[10, 2, -5], [25, 9, -5], [25, 9, -4.4], [10, 2, -4.4]], triangles: [[0, 1, 2], [0, 2, 3]] };
  assert.deepEqual(kinds(check(whole(deck, strut)).faults), ['solid']);
  const added = otherSides(whole(deck, strut));
  assert.equal(added.length, 2, 'the deck needs none');
  assert.deepEqual(check(closed(whole(deck, strut))).faults, []);
});

test('a deck that is seen from below only has no top, until it gets one', () => {
  const under: Solid = { points: deck.points, triangles: box([0, 60], [10, 11.6], [0, 10], 'top', 'west', 'east', 'south', 'north').triangles };
  const [fault] = check(under).faults;
  assert.deepEqual([fault.kind, Math.round(fault.area)], ['no top', 600]);
  assert.deepEqual(check(closed(under)).faults, []);
});

/** What is bare at a place, of these things. */
const bare = (x: number, y: number, z: number, up: number, ...of: Solid[]) => {
  const faces = new Faces(), { points, triangles } = whole(...of);
  faces.add(points.flat(), triangles.flat());
  return faces.bare(x, y, z, up);
};

test('the edge of a thick plate has a top, where its side leans in by a hair', () => {
  const lean: Solid = { ...deck, points: deck.points.map(([x, y, z]) => [x, y, y > 11 && !z ? 0.03 : z]) };
  assert.equal(bare(30, 10, 0.015, -1, lean), undefined);
  assert.deepEqual(bare(30, 10, 0.015, -1, { ...lean, triangles: lean.triangles.slice(2, 4) }), { from: 10, to: 10 });
});

test('a brace whose top ends inside a closed post, over another brace, is no solid air; without the post it is', () => {
  const post = box([20, 24], [-4, 40], [3, 7]), lower = box([10, 23], [20, 22], [3.5, 6.5]), brace = box([10, 23], [25, 26], [3.5, 6.5], 'under');
  assert.equal(bare(22, 26, 5, 1, post, lower, brace), undefined);
  assert.deepEqual(bare(22, 26, 5, 1, lower, brace), { from: 22, to: 26 });
});

test('a pier that ends in the air is a leg without a foot; one down into the water is none, nor is a bar or a deep cross beam', () => {
  const high = box([0, 60], [30, 31.6], [0, 10]), pier = (foot: number) => box([28, 32], [foot, 30], [3, 7]);
  const [fault, ...more] = check(whole(high, pier(5))).faults;
  assert.deepEqual([fault.kind, Math.round(fault.area), fault.from, fault.to, more.length], ['leg', 16, 0, 5, 0]);
  const bar = box([10, 10.6], [5, 30], [3, 3.6]), tower = [box([40, 44], [-4, 30], [-4, 0]), box([40, 44], [-4, 30], [10, 14]), box([40, 44], [12, 28], [0, 10])];
  assert.deepEqual(check(whole(high, pier(-4), bar, ...tower)).faults, []);
});

test('a pier that stands on an arch high over the water is no leg without a foot', () => {
  const xs = Array.from({ length: 41 }, (_, i) => -80 + 4 * i), top = (x: number) => 60 - x * x / 200;
  const arch: Solid = {
    points: xs.flatMap((x) => [[x, top(x) - 2, 2], [x, top(x), 2], [x, top(x), 8], [x, top(x) - 2, 8]] as [number, number, number][]),
    triangles: xs.slice(1).flatMap((_, i) => [0, 1, 2, 3].flatMap((k) => { const a = 4 * i + k, b = 4 * i + (k + 1) % 4; return [[a, a + 4, b + 4], [a, b + 4, b]] as [number, number, number][]; })),
  };
  const high = box([-80, 80], [70, 71.6], [0, 10]), pier = box([22, 26], [56.5, 70], [3, 7]);
  assert.deepEqual(check(whole(high, arch, pier)).faults, []);
  assert.deepEqual(kinds(check(whole(high, pier)).faults), ['leg']);
});

test('a building is not looked under, a footbridge between two is', () => {
  const house = { ...box([0, 20], [-1, 8], [0, 10], 'under'), sea: false, apart: true }, arm = { ...box([20, 40], [5, 8], [3, 6]), sea: false };
  assert.deepEqual(check(house), { area: 0, faults: [] });
  assert.deepEqual(check(house, arm).faults, []);
  // The floor in the middle of the arm is missing.
  const broken = { ...whole(box([20, 28], [5, 8], [3, 6], 'east'), box([28, 32], [5, 8], [3, 6], 'under', 'west', 'east'), box([32, 40], [5, 8], [3, 6], 'west')), sea: false };
  assert.deepEqual(kinds(check(house, broken).faults), ['solid']);
});

test('a landmark in parts, its roof apart from its walls: the house under the roof is no fault, air under a porch that is solid is one', () => {
  const walls = { ...box([0, 20], [0, 8], [0, 10], 'top', 'under'), sea: false }, roof = box([0, 20], [0, 8], [0, 10], 'under', 'west', 'east', 'south', 'north');
  const porch = (...without: Side[]) => ({ ...whole(roof, box([20, 44], [7, 8], [0, 10], ...without)), sea: false });
  assert.deepEqual(check(walls, porch()).faults, []);
  const { faults: [fault, ...more] } = check(walls, porch('under'));
  assert.deepEqual([fault.kind, Math.round(fault.area), more.length], ['solid', 240, 0]);
});
