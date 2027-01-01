import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeWorldTrees, encodeWorldTrees, WORLD_TREE_ZOOM, worldTree, WorldTreeTile, worldTreeTilesAround, type WorldTree,
} from '../src/worldTrees.ts';
import { localToGeo } from '../src/map.ts';
import { tileOf, tileRect } from '../src/worldTiles.ts';
import { treeShape } from '../src/trees.ts';

test('FLWT world trees round-trip encodes and decodes positions, heights and kinds', () => {
  const input: WorldTree[] = [
    { u: 0, v: 0, height: 4.2, kind: 0 },
    { u: 0.5, v: 0.25, height: 18.7, kind: 1 },
    { u: 1, v: 1, height: 24.0, kind: 5 },
  ];
  const encoded = encodeWorldTrees(input);
  assert.equal(encoded.byteLength, 8 + input.length * 8);
  const decoded = decodeWorldTrees(encoded);
  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i].u - input[i].u) < 1e-4);
    assert.ok(Math.abs(decoded[i].v - input[i].v) < 1e-4);
    assert.ok(Math.abs(decoded[i].height - input[i].height) < 0.06);
    assert.equal(decoded[i].kind, input[i].kind);
  }
});

test('a tile read a tree at a time, into the same one, has the trees of its file', () => {
  const input = Array.from({ length: 500 }, (_, i): WorldTree => ({ u: (i * 0.618) % 1, v: (i * 0.755) % 1, height: 2 + i % 40, kind: i % 6 })), file = encodeWorldTrees(input);
  file[8 + 3 * 8 + 6] = 200; // a kind of a later version
  // Not at the start of its buffer, as in a pack of tiles.
  const packed = new Uint8Array(file.length + 5);
  packed.set(file, 5);
  const tile = new WorldTreeTile(packed.subarray(5)), all = decodeWorldTrees(file), one = worldTree();
  assert.equal(tile.length, 500);
  for (let i = 0; i < 500; i++) assert.deepEqual({ ...tile.read(i, one) }, all[i]);
  assert.equal(all[3].kind, 0);
  assert.throws(() => new WorldTreeTile(file.subarray(0, 21)), /truncated record/);
});

test('FLWT handles empty tree tiles and rejects bad headers', () => {
  const empty = encodeWorldTrees([]);
  assert.equal(empty.byteLength, 8);
  assert.deepEqual(decodeWorldTrees(empty), []);
  assert.throws(() => decodeWorldTrees(new Uint8Array([1, 2, 3, 4, 1, 0, 0, 0])), /bad magic/);
  assert.throws(() => decodeWorldTrees(new Uint8Array([0x46, 0x4c, 0x57, 0x54, 99, 0, 0, 0])), /unsupported version/);
});

test('worldTreeTilesAround covers reach without missing the centre tile or exceeding reach', () => {
  const origin = { lat: 42.097499, lon: -70.67302, elevation: 2.7 };
  const reach = 2500;
  const tiles = worldTreeTilesAround(origin, 0, 0, reach);
  assert.ok(tiles.length >= 9);
  const centre = tileOf(origin.lat, origin.lon, WORLD_TREE_ZOOM);
  assert.ok(tiles.some((t) => t.z === centre.z && t.x === centre.x && t.y === centre.y));
  for (const tile of tiles) {
    const r = tileRect(origin, tile);
    const dx = Math.max(r.x0, 0, -r.x1);
    const dz = Math.max(r.z0, 0, -r.z1);
    assert.ok(Math.hypot(dx, dz) <= reach);
  }
});

test('worldTreeTilesAround gives each tile within reach, row by row, as asked of each alone', () => {
  // The last: over the line where longitude starts again.
  for (const origin of [{ lat: 42.1, lon: -70.67, elevation: 0 }, { lat: -45, lon: 168.7, elevation: 0 }, { lat: 16.7, lon: -179.999, elevation: 0 }]) for (let i = 0; i < 40; i++) {
    const x = Math.sin(i) * 30_000, z = Math.cos(1.7 * i) * 30_000, reach = 200 + 300 * i, zoom = 11 + i % 4, n = 2 ** zoom;
    const [lat, lon] = localToGeo(origin, x, z), centre = tileOf(lat, lon, zoom), all = [];
    for (let j = -40; j <= 40; j++) for (let k = -40; k <= 40; k++) {
      const tile = { z: zoom, x: (centre.x + k + n) % n, y: centre.y + j }, r = tileRect(origin, tile);
      if (Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1)) <= reach) all.push(tile);
    }
    assert.deepEqual(worldTreeTilesAround(origin, x, z, reach, zoom), all);
  }
});

test('treesClearOf: trees on a building or a road are left out, a courtyard keeps its tree', async () => {
  const { treesClearOf } = await import('../src/worldTrees.ts');
  const tree = (x: number, y: number) => ({ u: x / 4096, v: 1 - y / 4096, height: 10, kind: 0 });
  // A square building with a courtyard, and an east-west road at y = 3000, 20 units each side.
  const building = [[[1000, 1000], [1400, 1000], [1400, 1400], [1000, 1400]], [[1150, 1150], [1250, 1150], [1250, 1250], [1150, 1250]]] as [number, number][][];
  const roads = [{ line: [[0, 3000], [4096, 3000]] as [number, number][], half: 20, paved: 10 }];
  const trees = [tree(1050, 1050), tree(1200, 1200), tree(2000, 2000), tree(500, 3010), tree(500, 3050)];
  const kept = treesClearOf(trees, { extent: 4096, buildings: [building], roads, green: [], water: [] });
  assert.deepEqual(kept.map((t) => [Math.round(t.u * 4096), Math.round((1 - t.v) * 4096)]), [[1200, 1200], [2000, 2000], [500, 3050]]);
  assert.equal(treesClearOf(trees, { extent: 4096, buildings: [], roads: [], green: [], water: [] }).length, trees.length);
  const pond = [[[1900, 1900], [2100, 1900], [2100, 2100], [1900, 2100]]] as [number, number][][];
  assert.equal(treesClearOf(trees, { extent: 4096, buildings: [], roads: [], green: [], water: [pond] }).length, trees.length - 1, 'one stood in the pond');
});

test('treesClearOf: on green ground trees stand up to the paving, elsewhere past the pavement', async () => {
  const { treesClearOf } = await import('../src/worldTrees.ts');
  const tree = (x: number, y: number) => ({ u: x / 4096, v: 1 - y / 4096, height: 10, kind: 0 });
  // Two carriageways with a green strip between them, wide enough for one row of trees.
  const roads = [1000, 1030].map((y) => ({ line: [[0, y], [4096, y]] as [number, number][], half: 20, paved: 10 }));
  const green = [[[[0, 1005], [4096, 1005], [4096, 1025], [0, 1025]]]] as [number, number][][][];
  const at = (list: { v: number }[]) => list.map((t) => Math.round((1 - t.v) * 4096));
  const trees = [985, 1000, 1008, 1015, 1022, 1045, 1055].map((y) => tree(2000, y));
  assert.deepEqual(at(treesClearOf(trees, { extent: 4096, buildings: [], roads, green, water: [] })), [1015, 1055]);
  assert.deepEqual(at(treesClearOf(trees, { extent: 4096, buildings: [], roads, green: [], water: [] })), [1055]);
});

test('treesClearOf: the same trees as when every ring is asked, for shapes of many rings', async () => {
  const { treesClearOf } = await import('../src/worldTrees.ts');
  const { inRing } = await import('../src/math.ts');
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  // Rings of any size that lie over each other and past the tile's edge, as holes and neighbours do.
  const ring = (): [number, number][] => {
    const x = random() * 4400 - 150, y = random() * 4400 - 150, r = 10 + random() ** 4 * 1500, n = 3 + Math.floor(random() * 9);
    return Array.from({ length: n }, (_, i) => [Math.round(x + r * (0.4 + random()) * Math.cos(i / n * 2 * Math.PI)), Math.round(y + r * (0.4 + random()) * Math.sin(i / n * 2 * Math.PI))]);
  };
  const buildings = [1, 2, 40, 200, 0].map((n) => Array.from({ length: n }, ring)), water = [[ring(), ring()]];
  const trees = Array.from({ length: 3000 }, () => ({ u: random(), v: random(), height: 10, kind: 0 }));
  const plain = trees.filter((t) => ![...buildings, ...water].some((rings) => rings.filter((r) => inRing(r, t.u * 4096, (1 - t.v) * 4096)).length % 2));
  assert.ok(plain.length > 300 && plain.length < 2700, `${plain.length} of ${trees.length} are left`);
  assert.deepEqual(treesClearOf(trees, { extent: 4096, buildings, roads: [], green: [], water }), plain);
});

test('world tree tiles say by which rules and from whose land cover they were made', async () => {
  const { isOwnWorldTrees, isWorldTrees } = await import('../src/worldTrees.ts');
  const server = encodeWorldTrees([]), place = encodeWorldTrees([], true);
  assert.ok(isWorldTrees(server) && !isOwnWorldTrees(server) && isWorldTrees(place) && isOwnWorldTrees(place));
  server[5] = 0; // a tile from before the rules had a number
  assert.ok(!isWorldTrees(server) && decodeWorldTrees(server).length === 0, 'still read by the game');
});

test('clearingCover: a point in a map\'s metres is on what the tile it falls in holds', async () => {
  const { clearingCover } = await import('../src/worldTrees.ts');
  const { tileOf, tileRect } = await import('../src/worldTiles.ts');
  const origin = { lat: 42.36294444, lon: -71.00638888, elevation: 5.8 };
  const tile = tileOf(origin.lat, origin.lon, 14), rect = tileRect(origin, tile);
  // A road from west to east a quarter of the way down from the tile's north edge, 20 units each side.
  const clearings = { extent: 4096, buildings: [[[[2000, 3000], [2100, 3000], [2100, 3100], [2000, 3100]]]] as [number, number][][][], green: [], water: [], roads: [{ line: [[-64, 1024], [4160, 1024]] as [number, number][], half: 20, paved: 10 }] };
  const onRoad = clearingCover(origin, [{ tile, clearings }]);
  const unit = (rect.x1 - rect.x0) / 4096, x = (rect.x0 + rect.x1) / 2, z = rect.z1 - (rect.z1 - rect.z0) / 4;
  assert.ok(onRoad(x, z) && onRoad(rect.x0 + 1, z), 'to the edge');
  assert.ok(onRoad(x, z + 18 * unit) && !onRoad(x, z + 23 * unit) && !onRoad(x, z - 23 * unit));
  assert.ok(onRoad(x, rect.z1 - 3050 * unit) && !onRoad(x, rect.z1 - 2900 * unit), 'a building');
  assert.ok(!onRoad(rect.x1 + 5, z), 'another tile');
  assert.equal(clearingCover(origin, [])(x, z), false);
});

test('FLWT bounds tree kind codes to valid 0..5 range on encode and decode', () => {
  for (const badKind of [6, 99]) {
    const encoded = encodeWorldTrees([{ u: 0.5, v: 0.5, height: 10, kind: 1 }]);
    encoded[8 + 6] = badKind;
    const decoded = decodeWorldTrees(encoded);
    assert.equal(decoded[0].kind, 0);
    assert.doesNotThrow(() => treeShape(0, { x: 0, z: 0, height: 10, kind: decoded[0].kind }));
  }
  const encoded = encodeWorldTrees([
    { u: 0.1, v: 0.1, height: 8, kind: -1 },
    { u: 0.2, v: 0.2, height: 8, kind: 6 },
    { u: 0.3, v: 0.3, height: 8, kind: 99 },
    { u: 0.4, v: 0.4, height: 8, kind: Number.NaN },
  ]);
  const decoded = decodeWorldTrees(encoded);
  assert.deepEqual(decoded.map((t) => t.kind), [0, 0, 0, 0]);
});
