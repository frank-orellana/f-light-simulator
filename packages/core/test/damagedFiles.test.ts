// Files of maps, recordings, models and scenery that came damaged: cut short, empty, with bytes swapped, set or made up. Each decoder
// gives back something whole, with no NaN in it, or refuses it in words of its own; neither takes long, nor makes room for what is not
// there. Always the same damage: a seed each. Tracks, missions, ghosts and profiles: race, mission, recording and profileMerge tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeCityTile, decodeCityTile, emptyCover } from '../src/cityModels.ts';
import { decodeMountains, encodeMountains, mountainMesh } from '../src/farMountains.ts';
import { cutRecording, FLIGHT_RECORDING_FORMAT, FLIGHT_RECORDING_VERSION, parseFlightRecording, recordedAt, recordingGhost, recordingSpan, RECORDING_STRIDE } from '../src/flightRecording.ts';
import { parseModel } from '../src/model/model.ts';
import { MODELS } from '../src/model/models.ts';
import { parseMapObjects } from '../src/props.ts';
import { decodeStreets, encodeStreets } from '../src/streetFile.ts';
import { decodeTerrain, encodeTerrain, terrainHeight } from '../src/terrain.ts';
import { readPack, writePack } from '../src/tilePacks.ts';
import { decodeTrees, encodeTreeFile } from '../src/treeFile.ts';
import { decodeWorldAeroways, encodeWorldAeroways } from '../src/worldAeroways.ts';
import { decodeWorldBuildings, encodeWorldBuildings } from '../src/worldBuildings.ts';
import { decodeWorldPiers, encodeWorldPiers } from '../src/worldPiers.ts';
import { decodeStreetTile } from '../src/worldStreets.ts';
import { decodeWorldTrees, encodeWorldTrees } from '../src/worldTrees.ts';
import { decodeWorldWater, encodeWorldWater, WATER_SIDE } from '../src/worldWater.ts';

/** Numbers from 0 up to 1, the same for a seed. */
function numbers(seed: number) {
  return () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
type Random = ReturnType<typeof numbers>;
const pick = (random: Random, n: number) => Math.floor(random() * n);

/** A file as a bad disk, a cut connection or another program leaves it. Half the damage is near its start, where the counts are. */
function damage(file: Uint8Array, random: Random): Uint8Array<ArrayBuffer> {
  const at = (length: number) => pick(random, random() < 0.5 ? Math.min(length, 40) : length), way = random();
  if (way < 0.25) return Uint8Array.from(file.subarray(0, at(file.length)));
  const out = Uint8Array.from(file);
  if (way < 0.3) return Uint8Array.from({ length: pick(random, 400) }, () => pick(random, 256));
  for (let n = 1 + pick(random, 6); n > 0; n--) {
    const i = at(out.length), j = at(out.length);
    if (way < 0.5) [out[i], out[j]] = [out[j], out[i]];
    else out[i] = way < 0.7 ? pick(random, 2) * 255 : pick(random, 256);
  }
  return way < 0.95 ? out : Uint8Array.from([...out, ...out.subarray(0, pick(random, 30))]);
}

/** Where in it a number is none, or '' where all are. */
function notFinite(value: unknown, path = ''): string {
  if (typeof value === 'number') return Number.isFinite(value) ? '' : path || 'itself';
  if (ArrayBuffer.isView(value)) {
    if (value instanceof Float32Array || value instanceof Float64Array) for (let i = 0; i < value.length; i++) if (!Number.isFinite(value[i])) return `${path}[${i}]`;
    return '';
  }
  if (!value || typeof value !== 'object') return '';
  for (const [key, inside] of value instanceof Map ? value : Object.entries(value)) { const found = notFinite(inside, `${path}.${key}`); if (found) return found; }
  return '';
}

const line = Array.from({ length: 9 }, (_, i): [number, number] => [i * 20 - 70, i * 7]), share = (i: number) => (i * 0.37) % 1;
const heights = (side: number) => Float32Array.from({ length: side ** 2 }, (_, i) => 20 * Math.sin(i / 9));
const house = (i: number) => ({ u: share(i), v: share(2 * i), width: 9, length: 12, heading: 1, eave: 5, ridge: 8, kind: 'house' as const });
const wet = Uint8Array.from({ length: WATER_SIDE ** 2 }, (_, i) => Number((i % WATER_SIDE - 90) ** 2 + (i / WATER_SIDE - 120) ** 2 < 4000));
const tile = { z: 14, x: 4950, y: 6058 };
const city = { cover: emptyCover(), buildings: [0, 1, 2].map((i) => ({
  u: share(i), v: share(i + 1), tall: 40, facade: 'plain' as const, wall: [200, 190, 180] as [number, number, number], roof: [90, 90, 90] as [number, number, number],
  points: Array.from({ length: 24 }, (_, k) => k - 12), faces: [{ corners: [0, 1, 2, 2, 1, 3], start: 0, length: 9 }, { corners: [4, 5, 6], start: 9, length: 3 }], large: 1, own: 2,
})) };

const bytesOf = (file: Uint8Array<ArrayBuffer>) => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
/** Each kind of file: one that is whole, and what the game does with it. */
const FILES: Record<string, [whole: Uint8Array, read: (file: Uint8Array<ArrayBuffer>) => unknown]> = {
  'a map\'s heights': [encodeTerrain(2, 500, [17, 9, 5, 9].map((size) => ({ size, heights: heights(size) }))), (file) => {
    const terrain = decodeTerrain(bytesOf(file));
    return [terrain, [[0, 0], [-499, 499], [9e9, -3]].map(([x, z]) => terrainHeight(terrain, x, z))];
  }],
  'a map\'s streets': [encodeStreets({ x: 12, z: -40 }, [{ kind: 'minor', width_m: 7, points: line }, { kind: 'primary', width_m: 12, points: line.slice(3), bridge: true }]), decodeStreets],
  'a map\'s trees': [encodeTreeFile({ origin: { x: 5, z: 6 }, tileSize: 100, species: ['broadleaf', 'conifer'], trees: line.map(([x, z], i) => ({ x, z, height: 8 + i, species: i % 2, seed: i })) }), (file) => decodeTrees(file).map((tree) => ({ ...tree, kind: tree.kind ?? NaN }))],
  'far mountains': [encodeMountains({
    sectors: [{ start: 10, width: 60 }, { start: 200, width: 90 }], columns: Uint16Array.of(0, 512, 513, 1025), rows: Uint16Array.of(0, 4, 90, 512), heights: Int16Array.of(-5, 900, 20, 7), triangles: Uint16Array.of(0, 1, 2, 2, 1, 3),
  }), (file) => { const mountains = decodeMountains(bytesOf(file)); return [mountains, mountainMesh(mountains)]; }],
  'a pack of tiles': [writePack(new Map([['trees/14/4/7.bin', Uint8Array.of(1, 2, 3)], ['piers/14/5/7.bin', new Uint8Array()], ['streets/14/4/6.bin', Uint8Array.of(9)]])), readPack],
  'a tile\'s buildings': [encodeWorldBuildings(line.map((_, i) => house(i))), decodeWorldBuildings],
  'a tile\'s trees': [encodeWorldTrees(line.map((_, i) => ({ u: share(i), v: share(i + 5), height: 9, kind: i % 3 }))), decodeWorldTrees],
  'a tile\'s streets': [encodeStreets({ x: 0, z: 0 }, [{ kind: 'minor', width_m: 7, points: line }]), (file) => decodeStreetTile(file, tile, { lat: 42.1, lon: -71.2, elevation: 0 }, { x0: -40, z0: -40, x1: 40, z1: 40 })],
  'a tile\'s water': [encodeWorldWater(wet), (file) => decodeWorldWater(bytesOf(file))],
  'a tile\'s piers': [encodeWorldPiers([{ u: 0.2, v: 0.4, width: 3, length: 30, heading: 2, kind: 'dock' }, { u: 0.8, v: 0.4, width: 9, length: 90, heading: 1, kind: 'pier' }]), decodeWorldPiers],
  'a tile\'s aeroways': [encodeWorldAeroways({
    taxiways: [{ surface: 'asphalt', width: 15, ref: 'A', points: [[0, 0], [0.5, 0.5]] }], aprons: [{ surface: 'concrete', ring: [[0, 0], [0.2, 0], [0.2, 0.2]] }],
    helipads: [{ u: 0.4, v: 0.1, radius: 9, ref: 'H1' }], gates: [{ u: 0.1, v: 0.2, ref: '12', stand: { u: 0.1, v: 0.3, heading: 2, size: 'regional' } }, { u: 0.3, v: 0.2, ref: '' }],
  }), decodeWorldAeroways],
  'a tile\'s city': [encodeCityTile(city), (file) => {
    const read = decodeCityTile(file);
    return [read, read.buildings.map((b) => b.faces.map((f) => Array.from(f.corners, (c) => b.points[3 * c] ?? NaN)))];
  }],
};
/** The language's own words for a mistake in the code, or for too much memory; a file's reader has better ones. */
const isOwn = (e: unknown) => e instanceof Error && !(e instanceof TypeError || e instanceof RangeError || e instanceof SyntaxError);

for (const [name, [whole, read]] of Object.entries(FILES)) {
  test(`${name}, damaged: whole or refused`, () => {
    assert.equal(notFinite(read(Uint8Array.from(whole))), '', 'undamaged');
    const random = numbers(whole.length);
    let refused = 0;
    for (let n = 0; n < 1500; n++) {
      const file = n ? damage(whole, random) : new Uint8Array(), started = performance.now();
      let bad = '';
      try { bad = notFinite(read(file)); } catch (e) {
        refused++;
        assert.ok(isOwn(e), `damage ${n}: ${String(e)}`);
      }
      assert.equal(bad, '', `damage ${n}: no number there`);
      assert.ok(performance.now() - started < 1000, `damage ${n}: ${Math.round(performance.now() - started)} ms`);
    }
    assert.ok(refused > 100, `${refused} refused`);
  });
}

/** Something a file may have in any place by mistake. */
const JUNK = [null, 0, -1, 1e308, -7.5, '', 'x', '__proto__', true, [], [null], [1, 2], {}, { length: 3 }, { x: null }];
/** JSON with parts of it gone, doubled, moved or something else. */
function damageJson(whole: unknown, random: Random): unknown {
  const root = { whole: structuredClone(whole) } as Record<string, unknown>;
  for (let n = 1 + pick(random, 4); n > 0; n--) {
    const places: [Record<string, unknown>, string][] = [];
    const walk = (of: Record<string, unknown>) => { for (const key of Object.keys(of)) { places.push([of, key]); if (of[key] && typeof of[key] === 'object') walk(of[key] as Record<string, unknown>); } };
    walk(root);
    if (!places.length) break;
    const [of, key] = places[pick(random, places.length)], [from, other] = places[pick(random, places.length)], way = random();
    if (way < 0.5) of[key] = structuredClone(JUNK[pick(random, JUNK.length)]);
    else if (way < 0.75) { if (Array.isArray(of)) of.splice(Number(key), 1); else delete of[key]; } else of[key] = structuredClone(from[other]);
  }
  return root.whole;
}

const recording = {
  format: FLIGHT_RECORDING_FORMAT, version: FLIGHT_RECORDING_VERSION, meta: { aircraft: 'cadet', map: 'town' }, rate: 30,
  samples: Array.from({ length: 5 * RECORDING_STRIDE }, (_, i) => (i % RECORDING_STRIDE ? 0.25 : i / RECORDING_STRIDE)), events: [{ t: 1, kind: 'putBack', at: [1, 2, 3] }],
};
const JSON_FILES: Record<string, [whole: unknown[], read: (value: unknown) => unknown]> = {
  'a recorded flight': [[recording], (value) => {
    const read = parseFlightRecording(value);
    return read && read.samples.length ? [read, recordingGhost(read), recordingSpan(read), recordedAt(read, 2), cutRecording(read, 1, 3)] : 'refused';
  }],
  'a model': [MODELS.slice(0, 12), parseModel],
  'a map\'s scenery': [[{ version: 1, map: 'town', objects: [{ id: 'bridge', kind: 'footbridge', position: [-25, 0, 0], heading: 0 }],
    roads: [{ id: 'r', kind: 'kartTrack', closed: true, points: [[0, 0, 0], [20, 0, 0], [20, 0, 20]].map((position) => ({ position, width: 5 })).concat([{ position: [0, 0, 20], width: 5 }]) }] }], parseMapObjects],
};
for (const [name, [whole, read]] of Object.entries(JSON_FILES)) {
  test(`${name}, damaged: whole or refused`, () => {
    const random = numbers(name.length);
    for (const one of whole) assert.notEqual(read(one), 'refused');
    for (let n = 0; n < 1500; n++) {
      const value = n ? damageJson(whole[n % whole.length], random) : undefined;
      let bad = '';
      try { bad = notFinite(read(value)); } catch (e) { assert.ok(isOwn(e), `damage ${n}: ${e instanceof Error ? e.stack : ''}\n${JSON.stringify(value)?.slice(0, 300)}`); }
      assert.equal(bad, '', `damage ${n}: no number there`);
    }
  });
}

test('a few bytes that say they hold a gigabyte of heights are refused before there is room made for them', () => {
  const file = encodeTerrain(1, 500, [{ size: 5, heights: heights(5) }]), { arrayBuffers } = process.memoryUsage();
  file[20] = 14; // 2^14 + 1 a side
  assert.throws(() => decodeTerrain(bytesOf(Uint8Array.from(file))), /cut off/);
  assert.ok(process.memoryUsage().arrayBuffers - arrayBuffers < 1e6);
});
