import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lackingDecks as lacking, ontoGround, wholeDecks } from '../src/place/cityDecks.ts';
import { MARK } from '../src/place/scanSeen.ts';

const W = 300, H = 80, none = () => new Float32Array(W * H).fill(NaN);
const on = (x: number, z: number, x0: number, x1: number, z0: number, z1: number) => x >= x0 && x < x1 && z >= z0 && z < z1;
const fill = (to: Float32Array, x0: number, x1: number, z0: number, z1: number, y: number) => { for (let o = 0; o < to.length; o++) if (on(o % W, Math.floor(o / W), x0, x1, z0, z1)) to[o] = y; return to; };
/** What the scan marks. */
const marked = ({ top, marks }: { top: Float32Array; marks: Uint8Array }) => top.map((y, o) => (marks[o] & MARK.deck ? y : NaN));
const lackingDecks = (seen: { width: number; height: number; top: Float32Array; marks: Uint8Array }, ours: Float32Array, off?: Uint8Array, below?: Float32Array) => lacking(seen, marked(seen), ours, off, below);
/** A scan with a deck 16 m wide at 12 m from 20 to 280 m, every seventh of its cells without a point. */
const scan = (y = 12) => {
  const top = fill(none(), 20, 280, 30, 46, y);
  for (let o = 0; o < top.length; o += 7) top[o] = NaN;
  return { width: W, height: H, top, marks: Uint8Array.from(top, (v) => (v === v ? MARK.deck : 0)) };
};
const at = (of: Float32Array, x: number, z: number) => of[z * W + x];
const many = (of: Float32Array) => of.reduce((n, y) => n + (y === y ? 1 : 0), 0);

test('what the scan marks and we lack is a deck, whole and no wider than it is, without the lorries on it', () => {
  const seen = scan();
  fill(seen.top, 100, 112, 34, 37, 16);
  const deck = lackingDecks(seen, none());
  assert.ok(Math.abs(many(deck) - 260 * 16) < 100, `${many(deck)} m²`);
  for (let x = 25; x < 275; x += 5) assert.ok(Math.abs(at(deck, x, 36) - 12) < 0.01, `${at(deck, x, 36)} at ${x}`);
});

test('what the scan does not mark as a deck is none', () => {
  const seen = scan();
  seen.marks.fill(MARK.building);
  assert.equal(many(lackingDecks(seen, none())), 0);
});

test('a deck ends where ours begins, a metre under it, and comes to its height without a step', () => {
  const ours = fill(none(), 0, 150, 29, 47, 13), deck = lackingDecks(scan(), ours);
  assert.ok(Number.isNaN(at(deck, 140, 38)), 'no second deck');
  assert.ok(Math.abs(at(deck, 149, 38) - 12.95) < 0.01, 'on under ours');
  assert.ok(Math.abs(at(deck, 150, 38) - 12.95) < 0.05);
  for (let x = 151; x < 275; x++) assert.ok(Math.abs(at(deck, x, 38) - at(deck, x - 1, 38)) < 0.06, `a step at ${x}`);
  assert.ok(Math.abs(at(deck, 200, 38) - 12) < 0.01);
});

test('no strips are left beside ours, which is a little narrower than the scan\'s', () => {
  assert.equal(many(lackingDecks(scan(), fill(none(), 0, W, 33, 43, 12.2))), 0);
});

test('a deck well over one of ours is another; one of the library leaves none at any height', () => {
  const ours = fill(none(), 0, W, 20, 60, 5);
  assert.ok(many(lackingDecks(scan(), ours)) > 4000);
  assert.equal(many(lackingDecks(scan(), none(), new Uint8Array(W * H).fill(1))), 0);
});

test('a road beside ours at another height keeps its own', () => {
  const deck = lackingDecks(scan(), fill(none(), 0, W, 46, 60, 9.5));
  for (const z of [32, 38, 44]) assert.ok(Math.abs(at(deck, 150, z) - 12) < 0.01, `${at(deck, 150, z)} at ${z}`);
});

test('a wall or a pipe that is marked as a deck is none', () => {
  const top = fill(none(), 20, 280, 30, 32, 8);
  assert.equal(many(lackingDecks({ width: W, height: H, top, marks: Uint8Array.from(top, (v) => (v === v ? MARK.deck : 0)) }, none())), 0);
});

test('a deck goes on over the road beyond its end while our ground dips there, and not down its banks', () => {
  const deck = fill(none(), 20, 150, 30, 46, 12), n = W * H;
  // The road goes on at 12 m, 16 m wide; its banks fall 1 in 2. Our ground dips to 6 m at the deck's end and is back after 20 m.
  const road = Float32Array.from({ length: n }, (_, o) => 12 - 0.5 * Math.max(0, 30 - Math.floor(o / W), Math.floor(o / W) - 45)), hits = Uint16Array.from({ length: n }, (_, o) => (o % W >= 150 && o % 5 ? 1 : 0));
  const on = ontoGround(deck, W, H, { sum: road, hits }, (o) => Math.min(12, 6 + 0.3 * (o % W - 150)), () => false);
  for (let x = 150; x < 168; x++) assert.ok(Math.abs(at(deck, x, 38) - 12) < 0.2, `${at(deck, x, 38)} at ${x}`);
  assert.ok(on.every((o) => o % W < 172 && Math.floor(o / W) >= 28 && Math.floor(o / W) < 48), 'on the road alone, and no further than the dip');
});

test('a narrow road high over a wide one stays whole, and the wide one under it', () => {
  const seen = scan();
  for (let o = 0; o < seen.top.length; o++) if (on(o % W, Math.floor(o / W), 100, 110, 0, H)) { seen.top[o] = 20; seen.marks[o] = MARK.deck; }
  const below = none(), deck = lackingDecks(seen, none(), undefined, below);
  for (let z = 5; z < 75; z++) assert.equal(at(deck, 105, z), 20, `${z}`);
  assert.equal(at(deck, 95, 38), 12);
  assert.equal(at(deck, 115, 38), 12);
  assert.equal(at(below, 105, 38), 12, 'the road goes on under it');
  assert.ok(many(below) <= 12 * 16 && Number.isNaN(at(below, 105, 10)), 'and only there');
});

/** Ground at 2 m all over, but under what stands. */
const whole = (top: Float32Array, marks: Uint8Array) => ({
  width: W, height: H, cell: 1, top, marks, deck: marked({ top, marks }), hits: Uint16Array.from(top, (y) => (y === y ? 0 : 1)), sum: Float32Array.from(top, (y) => (y === y ? 0 : 2)),
  above: Uint8Array.from(top, (y) => (y === y ? 1 : 0)), through: new Uint8Array(W * H),
});
const marksOf = (x0: number, x1: number, z0: number, z1: number) => Uint8Array.from({ length: W * H }, (_, o) => (on(o % W, Math.floor(o / W), x0, x1, z0, z1) ? MARK.deck : 0));

test('a track of which the scan marks the middle alone is as wide as it is, over a road too', () => {
  const top = fill(fill(none(), 20, 280, 30, 46, 9), 100, 108, 2, 78, 21), marks = marksOf(20, 280, 30, 46);
  for (let o = 0; o < marks.length; o++) if (on(o % W, Math.floor(o / W), 100, 108, 2, 78)) marks[o] = on(o % W, 0, 103, 105, 0, 1) ? MARK.deck : 0;
  const seen = whole(top, marks), deck = lacking(seen, wholeDecks(seen), none());
  for (const z of [10, 38, 70]) for (const x of [100, 104, 107]) assert.ok(Math.abs(at(deck, x, z) - 21) < 0.01, `${at(deck, x, z)} at ${x}, ${z}`);
  assert.equal(at(deck, 90, 38), 9);
});

test('a ramp of which the scan marks the end alone goes on as far as it climbs evenly', () => {
  const top = none();
  for (let o = 0; o < top.length; o++) if (on(o % W, Math.floor(o / W), 20, 280, 30, 39)) top[o] = 8 + 0.04 * (o % W - 20);
  const decks = wholeDecks(whole(top, marksOf(20, 35, 30, 39)));
  for (let x = 20; x < 276; x++) assert.ok(at(decks, x, 34) > 7, `${x}`);
});

test('a roof beside a deck is none: a wide one at its height, or a narrow one at another', () => {
  const top = fill(fill(fill(none(), 20, 280, 30, 46, 12), 60, 120, 46, 78, 12.3), 160, 200, 46, 56, 16), decks = wholeDecks(whole(top, marksOf(20, 280, 30, 46)));
  assert.equal(at(decks, 90, 38), 12);
  assert.ok(Number.isNaN(at(decks, 90, 62)) && Number.isNaN(at(decks, 118, 76)), 'wide');
  assert.ok(Number.isNaN(at(decks, 180, 51)), 'higher');
});

test('a roof over a marked road does not take the road\'s mark, and a track over it does not lose its own', () => {
  const marks = marksOf(20, 280, 30, 46), road = fill(none(), 20, 280, 30, 46, 9);
  // A roof's eaves; and a track, marked at its end alone.
  const seen = { ...whole(fill(fill(road.slice(), 100, 110, 40, 78, 30), 200, 208, 2, 78, 21), marks), deck: fill(road, 200, 208, 2, 5, 21) };
  const decks = wholeDecks(seen);
  assert.equal(at(decks, 105, 43), 9);
  assert.ok(Number.isNaN(at(decks, 105, 60)));
  for (const z of [10, 38, 70]) assert.equal(at(decks, 204, z), 21);
});

test('a road that comes out from under another keeps its height up to its edges there', () => {
  const top = fill(fill(none(), 100, 126, 2, 78, 9), 20, 280, 30, 50, 20), deck = lackingDecks(whole(top, top.map((y) => (y === y ? MARK.deck : 0)) as unknown as Uint8Array), none());
  for (const z of [26, 29, 50, 54]) for (const x of [100, 103, 113, 125]) assert.equal(at(deck, x, z), 9, `${x}, ${z}`);
  assert.equal(at(deck, 103, 40), 20);
});
