import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { MAPS } from '../src/maps.ts';
import { needsGlb } from '../src/model/model.ts';
import '../src/model/models.ts'; // every built-in model in the catalogue
import {
  PROPS, ObjectsError, addModels, boxSpanAt, boxStructure, catalogueProblems, findModel, findProp, headroomAt,
  levelsAt, objectBoxes, objectBoxesOf, parseMapObjects, propCredits, removeModel, roadBoxes, roadEdges, roadSegments, roadSurface,
  roadSurfaceAt, ROAD_TOLERANCE,
  type MapObjects, type ObjectBox, type PropKind, type RoadPiece,
} from '../src/props.ts';
import { anglesOf } from '../src/turn.ts';
import { fieldWorld, insideStructure, topAt, touch } from '../src/world.ts';
import type { Vec3 } from '../src/math.ts';

/** The footbridge's measures (data/models/footbridge.json). */
const FOOTBRIDGE = { deck: 5, thickness: 0.4, width: 3, length: 16 };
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
      { id: 'c', kind: 'noSuchKind', position: [0, 0, 0], heading: 0 },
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
      { id: 'r8', kind: 'kartTrack', points: [{ position: [0, 0, 0] }, { position: [0, 0, 10] }, { position: [10, 0, 5] }] },
    ],
  });
  const all = problems.join('\n');
  for (const p of [
    /version 2/, /^map$/m, /id a used twice/, /a\.position/, /b\.kind: kartTrack is a road/, /c\.kind noSuchKind/,
    /d\.scale: footbridge does not stretch/, /f\.scale/, /r1\.kind: kerb is not a road/, /r2\.points: two or more/,
    /r3\.points: a loop needs three/, /r4: steeper than 45/, /r5: turns too sharply at point 1/, /r8: turns too sharply at point 1/, /r6: points 0 and 1 are closer/,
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
  const stretched = objectBoxesOf({ id: 't', kind: 'tyreWall', position: [10, 1, 20], heading: Math.PI / 2, scale: [1, 1, 2] }, wall);
  for (const b of stretched) assert.ok(near(b.top, 1.7) && near(b.bottom, 1));
  const hit = (x: number, z: number) => stretched.some((b) => boxSpanAt(b, x, z));
  assert.ok(hit(11.9, 20), 'east end');
  assert.ok(!hit(10, 21), 'across its width');
  // The footbridge's railings stand on the edges of its deck, wherever it is turned.
  const bridge = objectBoxesOf({ id: 'f', kind: 'footbridge', position: [0, 0, 0], heading: 0.4 }, findProp('footbridge') as PropKind);
  assert.ok(near(bridge[0].top, FOOTBRIDGE.deck) && near(bridge[0].bottom, FOOTBRIDGE.deck - FOOTBRIDGE.thickness));
  for (const r of bridge.slice(1)) assert.ok(r.bottom > FOOTBRIDGE.deck - 1e-9 && near(Math.abs(r.x * Math.cos(0.4) - r.z * Math.sin(0.4)), FOOTBRIDGE.width / 2 - 0.05));
  // Tilted 10°: its front end is higher than its back.
  const ramp = objectBoxesOf({ id: 'r', kind: 'tyreWall', position: [0, 0, 0], heading: 0, pitch: 0.17 }, wall);
  const topOf = (z: number) => Math.max(...ramp.map((b) => boxSpanAt(b, 0, z)?.[1] ?? 0));
  assert.ok(topOf(0.8) > topOf(-0.8) && topOf(-0.8) > 0);
});

const piece = (points: Vec3[], extra: Partial<RoadPiece> = {}): RoadPiece => ({ id: 'r', kind: 'kartTrack', points: points.map((position) => ({ position })), ...extra });
const kart = findProp('kartTrack') as PropKind;
const top = (boxes: ObjectBox[], x: number, z: number) => levelsAt(boxes, x, z)[0];
const ribbonTop = (road: RoadPiece, x: number, z: number) => roadSurfaceAt(road, kart)(x, z)[0];

/**
 * Samples the drawn ribbon of a road: points inside it, `inset` in from its edges, must stand
 * on its boxes at the ribbon's height (to within the tolerance); points `inset` out past its
 * edges (and past a banked slab's leaning side) must stand on nothing, ribbon or boxes.
 */
function sampleRibbon(road: RoadPiece, inset = 0.15) {
  const surface = roadSurfaceAt(road, kart), ribbon = (x: number, z: number) => surface(x, z)[0];
  const boxes = roadBoxes(road, kart);
  let inside = 0, outside = 0;
  for (const rows of roadSurface(road, kart)) {
    for (let k = 0; k + 1 < rows.length; k++) {
      for (const t of [0.25, 0.75]) {
        const l = rows[k].left.map((v, i) => v + (rows[k + 1].left[i] - v) * t) as Vec3;
        const r = rows[k].right.map((v, i) => v + (rows[k + 1].right[i] - v) * t) as Vec3;
        const w = Math.hypot(r[0] - l[0], r[2] - l[2]);
        const ux = (r[0] - l[0]) / w, uz = (r[2] - l[2]) / w;
        // A banked slab's side leans out under its raised edge, as far as it is thick.
        const lean = (kart.road?.thickness ?? 0) * Math.abs(l[1] - r[1]) / Math.hypot(w, l[1] - r[1]);
        for (const s of [inset / w, 0.25, 0.5, 0.75, 1 - inset / w]) {
          const x = l[0] + (r[0] - l[0]) * s, z = l[2] + (r[2] - l[2]) * s;
          const want = ribbon(x, z), got = top(boxes, x, z);
          assert.ok(want !== undefined && got !== undefined && near(want, got, ROAD_TOLERANCE + 1e-6), `at ${x}, ${z}: ribbon ${want}, boxes ${got}`);
          inside++;
        }
        const out = inset + lean;
        for (const [x, z] of [[l[0] - ux * out, l[2] - uz * out], [r[0] + ux * out, r[2] + uz * out]]) {
          // Only points truly that far from the ribbon: at a sharp bend's inner corner, a step
          // out from one stretch lands on the next one's edge.
          const clear = Array.from({ length: 12 }, (_, k) => (k * Math.PI) / 6)
            .every((a) => ribbon(x + Math.cos(a) * (out - ROAD_TOLERANCE), z + Math.sin(a) * (out - ROAD_TOLERANCE)) === undefined);
          if (!clear || ribbon(x, z) !== undefined) continue;
          assert.equal(top(boxes, x, z), undefined, `no solid road outside the ribbon at ${x}, ${z}`);
          outside++;
        }
      }
    }
  }
  return { inside, outside };
}

test('roadBoxes: a road that widens is solid as far as it is drawn, and no farther (review of PR 78)', () => {
  const road = piece([[0, 5, 0], [0, 5, 20]]);
  road.points[0].width = 2;
  road.points[1].width = 10;
  const boxes = roadBoxes(road, kart);
  // 4.8 m either side at z 19: drawn, so solid.
  assert.ok(near(top(boxes, 4, 19), 5, ROAD_TOLERANCE));
  assert.ok(near(top(boxes, -4.7, 19), 5, ROAD_TOLERANCE));
  // 1.2 m either side at z 1: x 2 is off the road.
  assert.equal(top(boxes, 2, 1), undefined);
  assert.ok(sampleRibbon(road).outside > 0);
});

test('roadBoxes: a stretch whose width changes lies along its edges: a few boxes, not one a metre', () => {
  // 8 m narrowing to 4 m over 30 m: each half lies along its own edge (138 boxes before).
  const narrowing = piece([[0, 0, 0], [0, 0, 30]]);
  narrowing.points[0].width = 8;
  narrowing.points[1].width = 4;
  assert.ok(roadBoxes(narrowing, kart).length <= 12, `${roadBoxes(narrowing, kart).length} boxes`);
  assert.ok(sampleRibbon(narrowing).outside > 0);
  // A pit lane widening by 2 m over 60 m: one box per half (16 before).
  const pits = piece([[-30, 0.05, -14], [30, 0.05, -14]]);
  pits.points[0].width = 4;
  pits.points[1].width = 6;
  assert.ok(roadBoxes(pits, kart).length <= 2, `${roadBoxes(pits, kart).length} boxes`);
  sampleRibbon(pits);
  // Five stretches whose width and bank change, as a karting circuit's may (660 boxes before).
  const circuit = piece([[0, 0, 0], [0, 0, 30], [20, 1, 50], [50, 2, 50], [70, 2, 20], [70, 0, 0]]);
  [[], [10, 0.1], [7, -0.08], [12, 0.12], [8], [6, -0.1]].forEach(([width, bank], k) => Object.assign(circuit.points[k], width ? { width } : {}, bank ? { bank } : {}));
  assert.ok(roadBoxes(circuit, kart).length < 200, `${roadBoxes(circuit, kart).length} boxes`);
  const { inside, outside } = sampleRibbon(circuit);
  assert.ok(inside > 100 && outside > 20);
  // The overpass sketch's two roads: 326 boxes before.
  const file = parseMapObjects(sketch());
  const roads = objectBoxes(file).filter((b) => file.roads.some((r) => r.id === b.of));
  assert.ok(roads.length < 250, `${roads.length} boxes`);
  sampleRibbon(file.roads.find((r) => r.kind === 'kartTrack') as RoadPiece);
});

test('roadBoxes: a bank that changes along a stretch, up a ramp, matches the ribbon on both sides', () => {
  const banked = piece([[0, 5, 0], [0, 5, 20]]);
  banked.points[1].bank = 0.4;
  // Near the unbanked end, 3 m right of the middle, the road is still close to level (review: 4.39 before).
  assert.ok(near(top(roadBoxes(banked, kart), 3, 0.1), ribbonTop(banked, 3, 0.1), ROAD_TOLERANCE));
  assert.ok(Math.abs(ribbonTop(banked, 3, 0.1) - 5) < 0.01);
  sampleRibbon(banked);
  // A ramp that banks into a bend, narrows, and climbs over a crest.
  const ramp = piece([[0, 0, 0], [0, 2, 20], [8, 3, 35], [25, 3, 40]]);
  Object.assign(ramp.points[1], { bank: 0.15 });
  Object.assign(ramp.points[2], { bank: 0.3, width: 6 });
  Object.assign(ramp.points[3], { bank: -0.1 });
  const { inside, outside } = sampleRibbon(ramp);
  assert.ok(inside > 50 && outside > 20);
});

test('roadBoxes: a bend is mitred alike in the ribbon and the boxes, with no solid road outside it', () => {
  // The review's bend. The ribbon now keeps its 8 m width round the corner (mitred), so its outer
  // corner is at -4, 24: -3.8, 23.8 is road, drawn and solid; just past the corner is neither.
  const bend = piece([[0, 5, 0], [0, 5, 20], [20, 5, 20]]);
  const { left, right } = roadEdges(bend, kart);
  assert.ok(near(left[1][0], -4) && near(left[1][2], 24) && near(right[1][0], 4) && near(right[1][2], 16));
  const boxes = roadBoxes(bend, kart);
  assert.ok(near(ribbonTop(bend, -3.8, 23.8), 5) && near(top(boxes, -3.8, 23.8), 5, ROAD_TOLERANCE));
  for (const [x, z] of [[-4.2, 24.2], [-4.1, 20], [0, 24.1], [4.1, 10], [10, 15.9]]) {
    assert.equal(ribbonTop(bend, x, z), undefined, `${x}, ${z} is off the road`);
    assert.equal(top(boxes, x, z), undefined, `${x}, ${z} has no phantom road`);
  }
  sampleRibbon(bend);
  // Up on a deck, the same: open sky beside the outer corner, the deck's underside under it.
  const raised = roadBoxes(piece([[0, 5, 0], [0, 5, 20], [20, 5, 20]]), kart);
  assert.equal(headroomAt(raised, -4.2, 0, 24.2), Infinity);
  assert.ok(near(headroomAt(raised, -3.8, 0, 23.8), 5 - (kart.road?.thickness ?? 0), ROAD_TOLERANCE));
  // Gentler bends and a loop, sampled all round.
  sampleRibbon(piece([[0, 0, 0], [30, 0, 0], [45, 0.5, 15], [45, 1, 40], [20, 1, 50], [-5, 0.5, 35]], { closed: true }));
  assert.equal(roadSegments(piece([[0, 0, 0], [10, 0, 0], [10, 0, 10]], { closed: true })).length, 3);
});

test('roadBoxes: the road top is on its centreline, and a raised stretch is a deck open below', () => {
  const road = piece([[0, 0, 0], [0, 2, 20], [0, 2, 40]]);
  const boxes = roadBoxes(road, kart);
  for (const [z, y] of [[0.5, 0.05], [10, 1], [19, 1.9], [30, 2]]) {
    assert.ok(near(top(boxes, 0, z), y, ROAD_TOLERANCE), `at z ${z}: ${top(boxes, 0, z)} vs ${y}`);
  }
  assert.ok(near(headroomAt(boxes, 0, 0, 30), 2 - (kart.road?.thickness ?? 0), ROAD_TOLERANCE));
  assert.equal(headroomAt(boxes, 0, 1.8, 30), 0, 'inside the deck');
  assert.equal(headroomAt(boxes, 20, 0, 30), Infinity, 'beside it');
  // A straight stretch of constant width and bank needs one box.
  assert.equal(roadBoxes(piece([[0, 0, 0], [0, 0, 50]]), kart).length, 1);
});

test('levelsAt: leaves out tops covered by another solid, keeps separate levels', () => {
  // A pillar's top inside the deck it holds up is no level (review of PR 78).
  const bridge = objectBoxes(parseMapObjects({
    version: 1, map: 'town',
    objects: [
      { id: 'b', kind: 'footbridge', position: [0, 0, 0], heading: 0 },
      { id: 'p', kind: 'pillar', position: [0, 0, 6.5], heading: 0, scale: [1, 1.05, 1] },
    ],
  }));
  assert.deepEqual(levelsAt(bridge, 0, 6.5), [FOOTBRIDGE.deck]);
  // A tyre wall on a road: its top is a level, the road under it is not.
  const wall = objectBoxes(parseMapObjects({
    version: 1, map: 'town',
    objects: [{ id: 't', kind: 'tyreWall', position: [0, 0.05, 10], heading: 0 }],
    roads: [{ id: 'r', kind: 'kartTrack', points: [{ position: [0, 0.05, 0] }, { position: [0, 0.05, 20] }] }],
  }));
  assert.deepEqual(levelsAt(wall, 0, 10).map((t) => Math.round(t * 100) / 100), [0.75]);
  assert.deepEqual(levelsAt(wall, 2, 10).map((t) => Math.round(t * 100) / 100), [0.05]);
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
  assert.deepEqual(levelsAt(boxes, -25, 6.5), [FOOTBRIDGE.deck], 'the deck on its pillar: the pillar top is inside the deck');
  assert.equal(headroomAt(boxes, -25, FOOTBRIDGE.deck + 0.01, 6.5), Infinity);
  // The pit lane widens to its last point.
  const pits = file.roads[1];
  const rows = roadSurface(pits, findProp('pitLane')).at(0) ?? [];
  const width = (i: number) => Math.hypot(rows[i].right[0] - rows[i].left[0], rows[i].right[2] - rows[i].left[2]);
  assert.ok(near(width(0), 5) && near(width(rows.length - 1), 6));
  // Every stretch of the sketch's track stands where it is drawn.
  sampleRibbon(file.roads[0]);
});

test('authored roads are solid in flight with room below the overpass', () => {
  const town = MAPS.find((map) => map.id === 'town')!;
  const map = { ...town, structures: [], trees: [], objects: parseMapObjects(sketch()) };
  const world = fieldWorld(map);
  assert.ok(near(world.heightAt(0, 0), 5.5, ROAD_TOLERANCE));
  assert.ok(world.touchAt([0, 5.25, 0], touch()).depth > 0);
  assert.ok(world.touchAt([0, 2, 0], touch()).depth <= 0);
  assert.equal(world.touchAt([0, 0.02, 0], touch()).surface, 'asphalt');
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

test('every kind is in the catalogue once, with files only for pieces from outside and pictures', () => {
  assert.equal(new Set(PROPS.map((k) => k.id)).size, PROPS.length);
  for (const k of PROPS) assert.equal(!!k.model, !!findModel(k.id) && needsGlb(findModel(k.id)!), k.id);
});

test('removeModel: a deleted model leaves the catalogue; a road, or no model, changes nothing', () => {
  const kerb = findModel('kerb')!, before = PROPS.length;
  removeModel('kerb');
  assert.equal(findModel('kerb'), undefined);
  assert.equal(findProp('kerb'), undefined);
  removeModel('kerb');
  removeModel(PROPS.find((k) => k.placement === 'road')!.id);
  assert.equal(PROPS.length, before - 1);
  addModels([kerb]);
  assert.equal(PROPS.length, before);
});
