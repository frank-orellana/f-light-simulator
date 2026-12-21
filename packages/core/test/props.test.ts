import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { MAPS } from '../src/maps.ts';
import {
  FOOTBRIDGE, PROPS, ObjectsError, anglesOf, boxSpanAt, boxStructure, catalogueProblems, findProp, headroomAt,
  levelsAt, objectBoxes, objectBoxesOf, parseMapObjects, propCredits, roadBoxes, roadEdges, roadSegments,
  type MapObjects, type ObjectBox, type PropKind, type RoadPiece,
} from '../src/props.ts';
import { insideStructure, topAt, touch } from '../src/world.ts';
import type { Vec3 } from '../src/math.ts';

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
const sketch = () => JSON.parse(readFileSync(new URL('cases/karting-overpass.objects.json', import.meta.url), 'utf8')) as unknown;
const problemsOf = (json: unknown) => {
  try { parseMapObjects(json); return []; } catch (e) { assert.ok(e instanceof ObjectsError); return e.problems; }
};

test('catalogue: every kind is sound, our own or under a licence a commercial game may use', () => {
  assert.deepEqual(catalogueProblems(), []);
  for (const id of ['kartTrack', 'pitLane', 'footpath', 'kerb', 'tyreWall', 'footbridge', 'pillar']) assert.ok(findProp(id), id);
  assert.deepEqual(propCredits(), [], 'no outside models yet, so nothing to credit');
});

test('catalogue: outside models need their page, author and (CC BY) a credit; NC and ND are refused', () => {
  const kerb = findProp('kerb') as PropKind;
  const withSource = (source: object): PropKind => ({ ...kerb, id: 'x', source: source as PropKind['source'] });
  assert.match(catalogueProblems([withSource({ origin: 'sketchfab', licence: 'CC-BY-NC-4.0', author: 'A', url: 'https://a' })]).join(), /licence CC-BY-NC/);
  assert.match(catalogueProblems([withSource({ origin: 'kenney', licence: 'CC0-1.0' })]).join(), /author and page/);
  assert.match(catalogueProblems([withSource({ origin: 'polypizza', licence: 'CC-BY-4.0', author: 'A', url: 'https://a' })]).join(), /needs a credit/);
  assert.match(catalogueProblems([withSource({ origin: 'kenney', licence: 'own' })]).join(), /only our own/);
  const credited = withSource({ origin: 'polypizza', licence: 'CC-BY-4.0', author: 'A', url: 'https://poly.pizza/m/1', credit: 'Cone by A (CC BY 4.0)' });
  assert.deepEqual(catalogueProblems([credited, { ...credited, id: 'y' }]), []);
  assert.deepEqual(propCredits([credited, { ...credited, id: 'y' }]), ['Cone by A (CC BY 4.0)'], 'one credit, once');
  assert.match(catalogueProblems([kerb, kerb]).join(), /used twice/);
  assert.match(catalogueProblems([{ ...kerb, id: 's', stretch: true, boxes: [{ at: [0, 0, 0], size: [1, 1, 1], pitch: 0.2 }] }]).join(), /cannot be turned/);
});

test('parseMapObjects: the karting sketch parses, with the defaults left out', () => {
  const file = parseMapObjects(sketch());
  assert.equal(file.map, 'town');
  assert.equal(file.roads.length, 2);
  assert.equal(file.objects.length, 5);
  assert.equal(file.roads[0].closed, true);
  assert.equal(file.roads[1].closed, undefined);
  assert.deepEqual(file.objects[0], { id: 'bridge', kind: 'footbridge', position: [-25, 0, 0], heading: 0 });
  assert.deepEqual(parseMapObjects({ version: 1, map: 'town' }), { version: 1, map: 'town', objects: [], roads: [] });
});

test('parseMapObjects: lists every problem it finds', () => {
  const problems = problemsOf({
    version: 2,
    objects: [
      { id: 'a', kind: 'kerb', position: [0, 0, 0], heading: 0 },
      { id: 'a', kind: 'kerb', position: [0, 0], heading: 0 },
      { id: 'b', kind: 'kartTrack', position: [0, 0, 0], heading: 0 },
      { id: 'c', kind: 'slide', position: [0, 0, 0], heading: 0 },
      { id: 'd', kind: 'footbridge', position: [0, 0, 0], heading: 0, scale: [1, 2, 1] },
      { id: 'e', kind: 'pillar', position: [0, 0, 0], heading: 0, scale: [1, 2, 1] },
      { id: 'f', kind: 'pillar', position: [0, 0, 0], heading: 0, scale: -1 },
    ],
    roads: [
      { id: 'r1', kind: 'kerb', points: [{ position: [0, 0, 0] }, { position: [10, 0, 0] }] },
      { id: 'r2', kind: 'kartTrack', points: [{ position: [0, 0, 0] }] },
      { id: 'r3', kind: 'kartTrack', closed: true, points: [{ position: [0, 0, 0] }, { position: [10, 0, 0] }] },
      { id: 'r4', kind: 'kartTrack', points: [{ position: [0, 0, 0] }, { position: [10, 11, 0] }] },
      { id: 'r5', kind: 'kartTrack', points: [{ position: [0, 0, 0] }, { position: [0, 0, 10] }, { position: [0.5, 0, 0] }] },
      { id: 'r6', kind: 'kartTrack', points: [{ position: [0, 0, 0] }, { position: [0.1, 0, 0.1] }] },
      { id: 'r7', kind: 'kartTrack', points: [{ position: [0, 0, 0], bank: 1 }, { position: [10, 0, 0] }] },
    ],
  });
  const all = problems.join('\n');
  for (const p of [
    /version 2/, /^map$/m, /id a used twice/, /a\.position/, /b\.kind: kartTrack is a road/, /c\.kind slide/,
    /d\.scale: footbridge does not stretch/, /f\.scale/, /r1\.kind: kerb is not a road/, /r2\.points: two or more/,
    /r3\.points: a loop needs three/, /r4: steeper than 45/, /r5: turns too sharply at point 1/, /r6: points 0 and 1 are closer/,
    /r7\.points\[0\]\.bank/,
  ]) assert.match(all, p);
  assert.doesNotMatch(all, /^e\./m, 'a pillar stretches');
  assert.deepEqual(problemsOf(null), ['not an object']);
});

test('anglesOf: undoes the turn world.ts gives a box, whatever its heading, pitch and roll', () => {
  // A box turned by the angles found from its own axes stands where it stood.
  const box = (heading: number, pitch: number, roll: number): ObjectBox =>
    ({ prop: 'p', of: 'o', x: 3, z: -2, width: 2, length: 5, top: 4, bottom: 1, heading, pitch, roll, surface: 'concrete' });
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < 50; i++) {
    const [h, p, r] = [rand() * Math.PI, rand() * 1.4, rand() * 1.4];
    const kind: PropKind = { id: 'k', placement: 'object', source: { origin: 'own', licence: 'own' }, surface: 'concrete', boxes: [{ at: [0, 0, 0], size: [2, 3, 5] }] };
    const [b] = objectBoxesOf({ id: 'o', kind: 'k', position: [3, 2.5, -2], heading: h, pitch: p, roll: r }, kind);
    const want = boxStructure(box(h, p, r));
    for (let j = 0; j < 20; j++) {
      const x = 3 + rand() * 4, z = -2 + rand() * 4;
      const a = topAt(want, x, z), c = topAt(boxStructure(b), x, z);
      assert.ok(Number.isNaN(a) ? Number.isNaN(c) : near(a, c, 1e-6), `top at ${x}, ${z}: ${a} vs ${c}`);
    }
  }
  assert.deepEqual(anglesOf([[1, 0, 0], [0, 1, 0], [0, 0, 1]]), { heading: 0, pitch: 0, roll: 0 });
});

test('boxSpanAt: its top is what the physics stands on, its bottom where a deck ends', () => {
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < 40; i++) {
    const b: ObjectBox = {
      prop: 'p', of: 'o', x: 0, z: 0, width: 3, length: 6, top: 5, bottom: 4.4,
      heading: rand() * 3, pitch: rand() * 0.6, roll: rand() * 0.6, surface: 'concrete',
    };
    for (let j = 0; j < 30; j++) {
      const x = rand() * 4, z = rand() * 4;
      const span = boxSpanAt(b, x, z), top = topAt(boxStructure(b), x, z);
      if (!span) { assert.ok(Number.isNaN(top)); continue; }
      assert.ok(near(span[1], top), `${span[1]} vs ${top}`);
      // Just inside its top and bottom: inside the solid; just outside: not.
      const s = boxStructure(b);
      if (span[1] - span[0] < 0.02) continue;
      assert.equal(insideStructure(s, [x, span[1] - 0.005, z], touch()), true);
      assert.equal(insideStructure(s, [x, span[0] + 0.005, z], touch()), true);
      assert.equal(insideStructure(s, [x, span[1] + 0.005, z], touch()), false);
      assert.equal(insideStructure(s, [x, span[0] - 0.005, z], touch()), false);
    }
  }
});

test('objectBoxesOf: boxes follow the object turned, tilted and stretched', () => {
  const wall = findProp('tyreWall') as PropKind;
  // Turned to run east-west and stretched to 4 m long.
  const [b] = objectBoxesOf({ id: 't', kind: 'tyreWall', position: [10, 1, 20], heading: Math.PI / 2, scale: [1, 1, 2] }, wall);
  assert.equal(b.length, 4);
  assert.ok(near(b.top, 1.7) && near(b.bottom, 1));
  assert.ok(boxSpanAt(b, 11.9, 20), 'east end');
  assert.equal(boxSpanAt(b, 10, 21), undefined, 'across its width');
  // The footbridge's railings stand on the edges of its deck, wherever it is turned.
  const bridge = objectBoxesOf({ id: 'f', kind: 'footbridge', position: [0, 0, 0], heading: 0.4 }, findProp('footbridge') as PropKind);
  assert.equal(bridge.length, 3);
  assert.ok(near(bridge[0].top, FOOTBRIDGE.deck) && near(bridge[0].bottom, FOOTBRIDGE.deck - FOOTBRIDGE.thickness));
  for (const r of bridge.slice(1)) assert.ok(near(r.bottom, FOOTBRIDGE.deck) && near(Math.hypot(r.x, r.z), FOOTBRIDGE.width / 2 - 0.05));
  // Tilted 10°: its front end is higher than its back.
  const [ramp] = objectBoxesOf({ id: 'r', kind: 'tyreWall', position: [0, 0, 0], heading: 0, pitch: 0.17 }, wall);
  assert.ok((boxSpanAt(ramp, 0, 0.9)?.[1] ?? 0) > (boxSpanAt(ramp, 0, -0.9)?.[1] ?? 0));
});

const piece = (points: Vec3[], extra: Partial<RoadPiece> = {}): RoadPiece => ({ id: 'r', kind: 'kartTrack', points: points.map((position) => ({ position })), ...extra });
const kart = findProp('kartTrack') as PropKind;

test('roadBoxes: the road top is on its centreline, climbing and banked, with a deck under it', () => {
  // Up a ramp 2 m in 20 m, then level on a deck.
  const road = piece([[0, 0, 0], [0, 2, 20], [0, 2, 40]]);
  road.points[1].bank = road.points[2].bank = 0.1;
  const boxes = roadBoxes(road, kart);
  assert.equal(boxes.length, 2);
  for (const [z, y] of [[0.5, 0.05], [10, 1], [19, 1.9], [30, 2]]) {
    assert.ok(near(levelsAt(boxes, 0, z)[0], y, 0.02), `at z ${z}: ${levelsAt(boxes, 0, z)[0]} vs ${y}`);
  }
  // Up on the deck it is open below: room under it from the ground to its underside.
  assert.ok(near(headroomAt(boxes, 0, 0, 30), 2 - (kart.road?.thickness ?? 0), 0.03));
  assert.equal(headroomAt(boxes, 0, 1.8, 30), 0, 'inside the deck');
  assert.equal(headroomAt(boxes, 20, 0, 30), Infinity, 'beside it');
  // Banked: the edges roadEdges gives lie on the boxes' top, the right one lower.
  const edges = roadEdges(road, kart);
  const [l, r] = [edges.left[2], edges.right[2]];
  assert.ok(r[1] < 2 && l[1] > 2);
  assert.ok(near(r[0], 4 * Math.cos(0.1)) && near(l[0], -4 * Math.cos(0.1)), 'its right is east when it runs north');
  const inward = (p: Vec3) => [p[0] * 0.95, p[2] - 0.5] as const;
  const top = (p: Vec3) => levelsAt(boxes, ...inward(p))[0];
  assert.ok(near(top(r), 2 - 0.95 * (2 - r[1]), 0.03) && near(top(l), 2 + 0.95 * (l[1] - 2), 0.03));
});

test('roadBoxes: no gap at a corner, even up on a deck', () => {
  const road = piece([[0, 5, 0], [0, 5, 20], [20, 5, 20]]);
  const boxes = roadBoxes(road, kart);
  // The outside of the bend, just inside both edges: the corner a naive pair of boxes misses.
  assert.equal(levelsAt(boxes, -3.8, 23.8).length, 1);
  assert.ok(near(levelsAt(boxes, -3.8, 23.8)[0], 5));
  assert.equal(levelsAt(boxes, -4.5, 24.5).length, 0, 'but not past the edges');
  // A loop joins its last point to the first.
  assert.equal(roadSegments(piece([[0, 0, 0], [10, 0, 0], [10, 0, 10]], { closed: true })).length, 3);
});

test('the karting sketch: the track crosses over itself and the footbridge has room under it', () => {
  const file = parseMapObjects(sketch());
  const boxes = objectBoxes(file);
  // Where the deck crosses the ground straight: two levels, the deck on top.
  const levels = levelsAt(boxes, 0, 0);
  assert.equal(levels.length, 2);
  assert.ok(near(levels[0], 5.5, 0.01) && near(levels[1], 0.05, 0.01));
  // A kart on the lower road has the deck's underside above it; a drone flies through there.
  assert.ok(near(headroomAt(boxes, 0, 0.05, 0), 5.5 - 0.5 - 0.05, 0.01));
  // Under the footbridge: the road, then the deck 4.6 m up.
  assert.ok(near(headroomAt(boxes, -25, 0.05, 0), FOOTBRIDGE.deck - FOOTBRIDGE.thickness - 0.05, 0.01));
  assert.deepEqual(levelsAt(boxes, -25, 6.5).map((t) => Math.round(t * 10) / 10), [5, 4.6], 'the deck on its pillar');
  // The pit lane widens to its last point.
  const pits = file.roads[1];
  assert.equal(roadSegments(pits, findProp('pitLane')).at(0)?.width, 5.5);
});

test('every objects file in core parses, for a known map', () => {
  const dir = new URL('../src/data/maps/', import.meta.url);
  const ids = new Set(MAPS.map((m) => m.id));
  if (!existsSync(dir)) return;
  for (const map of readdirSync(dir)) {
    const file = new URL(`${map}/objects.json`, dir);
    if (!existsSync(file)) continue;
    const objects: MapObjects = parseMapObjects(JSON.parse(readFileSync(file, 'utf8')));
    assert.equal(objects.map, map, `${map}/objects.json is for its own map`);
    assert.ok(ids.has(map), `${map} is a map`);
  }
});

test('every kind is in the catalogue once, with a model where it needs one', () => {
  assert.equal(new Set(PROPS.map((k) => k.id)).size, PROPS.length);
  for (const k of PROPS) assert.equal(!!k.model, k.placement === 'object', k.id);
});
