import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alongRoad, besideRoad } from '../src/editor/alongRoad.ts';
import type { Vec3 } from '../src/math.ts';
import { bendMesh, bendPoint } from '../src/model/bend.ts';
import { modelMeshes } from '../src/model/mesh.ts';
import { MODELS } from '../src/model/models.ts';
import { boxSpanAt, findModel, findProp, objectBoxesOf, parseMapObjects, roadHeights, scaleOf, type MapObject, type PropKind, type RoadPiece } from '../src/props.ts';
import { applyAxes, axesOf } from '../src/turn.ts';

const kindOf = (id: string) => findProp(id) as PropKind;
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const nearV = (a: Vec3, b: Vec3, e = 1e-6) => a.forEach((v, i) => near(v, b[i], e));

test('bendPoint: a quarter turn to the right keeps the length and the middle', () => {
  const r = 4 / (Math.PI / 2);
  nearV(bendPoint([0, 1, 0], 4, Math.PI / 2), [0, 1, 0]);
  nearV(bendPoint([0, 0, 2], 4, Math.PI / 2), [r * (1 - Math.SQRT1_2), 0, r * Math.SQRT1_2]);
  nearV(bendPoint([0, 0, -2], 4, Math.PI / 2), [r * (1 - Math.SQRT1_2), 0, -r * Math.SQRT1_2]);
  nearV(bendPoint([r, 0, 1.3], 4, Math.PI / 2), [r, 0, 0], 1e-9); // the arc's centre
});

test('bendMesh: stays closed, facing outwards, with normals as its faces', () => {
  const [part] = modelMeshes(findModel('kerb')!, 'high');
  const bent = bendMesh(part, 2, -1);
  assert.ok(bent.indices.length > part.indices.length);
  const at = (i: number) => bent.positions.slice(i * 3, i * 3 + 3) as Vec3;
  const edges = new Map<string, number>(), key = (p: Vec3) => p.map((v) => Math.round(v * 1e5)).join();
  let volume = 0;
  for (let i = 0; i < bent.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(bent.indices[i + k]));
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const [k, l] = [key(p), key(q)];
      edges.set(`${k}|${l}`, (edges.get(`${k}|${l}`) ?? 0) + 1);
    }
  }
  for (const [e, n] of edges) assert.equal(edges.get(e.split('|').reverse().join('|')), n, 'a gap at ' + e);
  // The half of the kerb in this material, red: bent, a box about its middle keeps its volume.
  near(Math.abs(volume), 0.4 * 0.08 * 1, 0.0005);
  for (let i = 0; i < bent.normals.length; i += 3) near(Math.hypot(...bent.normals.slice(i, i + 3)), 1, 1e-6);
});

test('bendMesh: a kerb\'s stripes turn with the arc without being cut, and still meet its ends', () => {
  for (const detail of ['high', 'low'] as const) {
    const stripes = modelMeshes(findModel('kerbWide')!, detail).filter((p) => p.material !== 'concrete');
    for (const part of stripes) {
      const bent = bendMesh(part, 2, 0.35);
      assert.equal(bent.indices.length, part.indices.length);
      nearV(bent.positions.slice(0, 3) as Vec3, bendPoint(part.positions.slice(0, 3) as Vec3, 2, 0.35), 0.01);
    }
  }
});

test('bendMesh: a thin stripe on a wall stays on its face, however little it bends', () => {
  const wall = MODELS.find((m) => m.id === 'trackWall')!;
  for (const bend of [0.02, 0.05, -0.1, 0.4, -1]) {
    // Each side's outermost point of the wall and of its stripes, along it.
    const facing = (part: string) => modelMeshes(wall, 'high').filter((m) => m.part === part).flatMap((m) => {
      const { positions, indices } = bendMesh(m, 4, bend);
      return Array.from({ length: indices.length / 3 }, (_, i) => [0, 1, 2].map((k) => indices[i * 3 + k] * 3).map((j): Vec3 => [positions[j], positions[j + 1], positions[j + 2]]));
    });
    const reach = (triangles: Vec3[][], z: number, side: number) => Math.max(...triangles.flatMap((t) => t.flatMap((a, k) => {
      const b = t[(k + 1) % 3], share = (z - a[2]) / (b[2] - a[2]);
      return share >= 0 && share <= 1 ? [side * (a[0] + (b[0] - a[0]) * share)] : [];
    })));
    const base = facing('wall'), band = facing('band');
    for (let z = -1.63; z < 1.6; z += 0.1) for (const side of [-1, 1]) {
      // Two places, as one may be the hairline between two stripes.
      assert.ok([z, z + 0.02].some((at) => reach(band, at, side) > reach(base, at, side) + 0.001), `bend ${bend}, z ${z}`);
    }
  }
});

test('a bent object is solid where it is drawn, and not where it was', () => {
  const kind = kindOf('trackWall');
  const o: MapObject = { id: 'w', kind: 'trackWall', position: [50, 2, -20], heading: 0.7, scale: [1, 1, 3], bend: 1.2 };
  const boxes = objectBoxesOf(o, kind), solid = (p: Vec3) => boxes.some((b) => boxSpanAt(b, p[0], p[2]));
  const world = (p: Vec3) => applyAxes(axesOf(o.heading), p).map((v, i) => v + o.position[i]) as Vec3;
  for (let z = -5.9; z <= 5.9; z += 0.1) {
    assert.ok(solid(world(bendPoint([0, 0, z], 12, 1.2))), `middle at ${z}`);
    assert.ok(!solid(world(bendPoint([0.3, 0, z], 12, 1.2))) && !solid(world(bendPoint([-0.3, 0, z], 12, 1.2))), `beside it at ${z}`);
  }
  assert.ok(!solid(world([0, 0, 5.9])));
});

test('parseMapObjects: a bend is kept; on a kind that does not, or too tight, a problem', () => {
  const file = (kind: string, bend: unknown) => ({ version: 1, map: 'town', objects: [{ id: 'a', kind, position: [0, 0, 0], heading: 0, bend }], roads: [] });
  assert.equal(parseMapObjects(file('kerb', 0.5)).objects[0].bend, 0.5);
  assert.throws(() => parseMapObjects(file('bench', 0.5)), /does not bend/);
  assert.throws(() => parseMapObjects(file('kerb', 4)), /too tight/);
  assert.throws(() => parseMapObjects(file('kerb', 'x')), /a\.bend/);
});

/** The two ends of an object's middle line, in the world. */
function endsOf(o: MapObject): [Vec3, Vec3] {
  const length = kindOf(o.kind).footprint!.length * scaleOf(o)[2], turn = axesOf(o.heading, o.pitch, o.roll);
  return [-1, 1].map((s) => {
    const p: Vec3 = o.bend ? bendPoint([0, 0, (s * length) / 2], length, o.bend) : [0, 0, (s * length) / 2];
    return applyAxes(turn, p).map((v, i) => v + o.position[i]) as Vec3;
  }) as [Vec3, Vec3];
}

test('alongRoad: pieces round a loop meet end to end at the edge, on either side, either way', () => {
  const points = Array.from({ length: 48 }, (_, i) => {
    const a = (i * Math.PI * 2) / 48;
    return { position: [20 * Math.sin(a), 3, 20 * Math.cos(a)] as Vec3 };
  });
  const road: RoadPiece = { id: 'r', kind: 'kartTrack', points, closed: true, width: 8 };
  for (const [x, side, heading] of [[24.6, 'left', 0], [24.6, 'left', Math.PI], [15.6, 'right', 0]] as const) {
    const o: MapObject = { id: 'k', kind: 'kerb', position: [x, 3, 0.4], heading: heading + 0.2 };
    const beside = besideRoad(o, kindOf('kerb'), [road])!;
    assert.equal(beside.side, side);
    const list = alongRoad(o, kindOf('kerb'), { ...beside, gap: 0 }, 8).map((f): MapObject => ({ ...o, ...f }));
    assert.equal(list.length, 9);
    parseMapObjects({ version: 1, map: 'town', objects: list.map((f, i) => ({ ...f, id: `k${i}` })), roads: [] });
    list.forEach((f, i) => {
      const [back, front] = endsOf(f);
      if (i) nearV(back, endsOf(list[i - 1])[1], 0.003);
      const r = Math.hypot(front[0], front[2]);
      near(r, side === 'left' ? 24.2 : 15.8, 0.06);
      near(f.position[1], 3, 1e-6);
    });
    // Travelling the way it faces: north on the east side turns left, round a clockwise loop's centre.
    assert.ok(list.every((f) => (heading ? f.bend! >= 0 : f.bend! <= 0)) && list.some((f) => Math.abs(f.bend!) > 0.05));
    // All the way round, and no farther.
    const all = alongRoad(o, kindOf('kerb'), { ...beside, gap: 0 }, 500);
    assert.ok(all.length > 45 && all.length < 80);
  }
});

test('alongRoad: an open road ends the row; a rising, banked edge is followed; a kind that does not bend turns', () => {
  const road: RoadPiece = { id: 'r', kind: 'kartTrack', width: 6, points: [{ position: [0, 0, 0], bank: 0.1 }, { position: [0, 2, 20], bank: 0.1 }] };
  const o: MapObject = { id: 'k', kind: 'kerb', position: [3.3, 0, 2], heading: 0 };
  const beside = besideRoad(o, kindOf('kerb'), [road])!;
  assert.equal(beside.side, 'right');
  const list = alongRoad(o, kindOf('kerb'), { ...beside, gap: 0 }, 50);
  assert.equal(list.length, 9);
  near(list[0].pitch!, Math.atan2(2, 20), 1e-6);
  near(list[0].roll!, 0.1);
  assert.ok(list.every((f) => !f.bend) && list[0].position[1] < 0.2, 'lower than the middle, on the low side');
  const bench: MapObject = { id: 'b', kind: 'bench', position: [5, 0, 5], heading: 0 };
  const row = alongRoad(bench, kindOf('bench'), besideRoad(bench, kindOf('bench'), [road])!, 2);
  assert.ok(row.length === 3 && row.every((f) => !f.bend && f.scale === undefined));
  // Away from the road it keeps to the ground, though the road climbs.
  const wall: MapObject = { id: 'w', kind: 'trackWall', position: [6, 0.1, 3], heading: 0 };
  const flat = { levels: () => [0], follow: () => 0 };
  for (const f of alongRoad(wall, kindOf('trackWall'), besideRoad(wall, kindOf('trackWall'), [road])!, 3, flat)) assert.deepEqual([f.position[1], f.pitch], [0, 0]);
  assert.equal(besideRoad({ ...o, position: [60, 0, 0] }, kindOf('kerb'), [road]), undefined);
});

test('alongRoad: where a road climbs round a hairpin and twists, kerbs neither sink into it nor float', () => {
  // The town's kart circuit, corners 13 and 14.
  const points = ([[-47.5, 0.08, 114.5], [-45.7, 0.08, 112.4], [-45.02, 0.08, 110.23], [-45, 0.08, 108], [-45.55, 0.23, 105.85], [-46.63, 0.43, 103.69],
    [-48.14, 0.69, 101.93], [-50, 1, 101], [-51.78, 1.28, 100.98], [-53.87, 1.6, 101.47], [-56.17, 1.94, 102.37], [-58.58, 2.31, 103.58]] as Vec3[]).map((position) => ({ position }));
  const kind = kindOf('kerbWide'), width = kind.footprint!.width;
  const road: RoadPiece = { id: 'r', kind: 'kartTrack', points, width: 5.6 }, height = roadHeights(road, findProp('kartTrack'));
  const o: MapObject = { id: 'k', kind: 'kerbWide', position: [-47.3, 0.08, 110], heading: Math.PI };
  const list = alongRoad(o, kind, { road, side: 'right', gap: -width - 0.02 }, 5);
  assert.ok(list.length === 6 && list.some((f) => Math.abs(f.bend!) > 0.5));
  for (const f of list) {
    const axes = axesOf(f.heading, f.pitch, f.roll), length = 2 * scaleOf(f)[2];
    for (const x of [-width / 2, 0, width / 2]) {
      for (const z of [-0.45, 0, 0.45]) {
        const own: Vec3 = [x, 0, z * length];
        const [px, py, pz] = applyAxes(axes, f.bend ? bendPoint(own, length, f.bend) : own).map((v, i) => v + f.position[i]);
        const over = py - height(px, pz, py)!;
        assert.ok(over > -0.015 && over < 0.12, `${over} m over the road`);
      }
    }
  }
});
