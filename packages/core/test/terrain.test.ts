import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heightAt, PILOT_EYES, withTerrain, type FieldMap } from '../src/map.ts';
import { MAPS } from '../src/maps.ts';
import { decodeTerrain, encodeTerrain, terrainHeight, terrainReach, type TerrainChunk } from '../src/terrain.ts';
import { fieldWorld, touch } from '../src/world.ts';
import { tileOf, tileRect } from '../src/worldTiles.ts';

/** count x count chunks of side chunk metres, heights from f(x, z). */
function makeTerrain(count: number, chunk: number, size: number, f: (x: number, z: number) => number) {
  const reach = count * chunk / 2, chunks: TerrainChunk[] = [];
  for (let cj = 0; cj < count; cj++) {
    for (let ci = 0; ci < count; ci++) {
      const heights = new Float32Array(size * size);
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          heights[j * size + i] = f(-reach + (ci + i / (size - 1)) * chunk, -reach + (cj + j / (size - 1)) * chunk);
        }
      }
      chunks.push({ size, heights });
    }
  }
  return { count, chunk, chunks };
}

const slope = (x: number, z: number) => 0.05 * x - 0.02 * z + 10;

test('a terrain file reads back as written, to its step', () => {
  const t = makeTerrain(3, 100, 17, slope);
  const read = decodeTerrain(encodeTerrain(t.count, t.chunk, t.chunks).buffer as ArrayBuffer);
  assert.equal(read.count, 3);
  assert.equal(read.chunk, 100);
  assert.ok(read.step <= 0.01);
  for (const [i, c] of t.chunks.entries()) {
    assert.equal(read.chunks[i].size, c.size);
    for (let k = 0; k < c.heights.length; k++) assert.ok(Math.abs(read.chunks[i].heights[k] - c.heights[k]) <= read.step);
  }
});

test('heights between samples follow the ground; beyond the edge, the edge', () => {
  const t = { ...makeTerrain(4, 64, 9, slope), step: 0.01 };
  assert.equal(terrainReach(t), 128);
  for (const [x, z] of [[0, 0], [13.3, -71.2], [-127, 127], [63.99, 64.01]]) {
    assert.ok(Math.abs(terrainHeight(t, x, z) - slope(x, z)) < 1e-4, `${x},${z}`);
  }
  assert.ok(Math.abs(terrainHeight(t, 500, 0) - slope(128, 0)) < 1e-4);
});

test('a map on terrain: heights from it, structures standing on it', () => {
  const t = { ...makeTerrain(4, 64, 9, slope), step: 0.01 };
  const map: FieldMap = {
    ...MAPS[0], structures: [{ kind: 'house', x: 40, z: 20, width: 8, length: 10, top: 5, ridge: 8, surface: 'asphalt' }],
    spots: { airplane: { position: [30, 0, -60], heading: 0, pilot: [33, PILOT_EYES, -60] } },
  };
  const on = withTerrain(map, t);
  assert.ok(Math.abs(heightAt(on, 40, -50) - slope(40, -50)) < 1e-4);
  const house = on.structures[0], ground = slope(40, 20);
  assert.ok(Math.abs(house.ground! - ground) < 1e-4);
  assert.ok(Math.abs(house.top - (5 + ground)) < 1e-4);
  assert.ok(Math.abs(house.ridge! - (8 + ground)) < 1e-4);
  assert.ok(house.bottom! < slope(36, 25) - 0.9, 'below its lowest corner');
  // An RC pilot's eyes are as high above the ground there as anywhere.
  for (const pilot of [on.pilot, on.spots!.airplane!.pilot!]) {
    assert.ok(Math.abs(pilot[1] - terrainHeight(t, pilot[0], pilot[2]) - PILOT_EYES) < 1e-3);
  }
  // The physics stands on its roof and on the ground beside it.
  const world = fieldWorld(on);
  assert.ok(Math.abs(world.heightAt(40, 20) - (8 + ground)) < 1e-3);
  assert.ok(Math.abs(world.heightAt(-30, 60) - slope(-30, 60)) < 1e-3);
  assert.equal(map.structures[0].top, 5, 'the map itself is left as it was');
});

test("beyond a real place's terrain, the world's tiles shown are the ground; their sea is water", () => {
  const origin = { lat: 42.0984, lon: -70.6722, elevation: 3 };
  const on = withTerrain({ ...MAPS[0], origin, water: undefined }, { ...makeTerrain(2, 64, 9, slope), step: 0.01 });
  const tile = tileOf(origin.lat, origin.lon, 12), r = tileRect(origin, tile);
  // A tile rising eastwards from the sea (0 m above sea level) to 100 m.
  const size = 9, heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) heights[j * size + i] = i * 12.5;
  const x = r.x0 + (r.x1 - r.x0) * 0.75, z = (r.z0 + r.z1) / 2; // beyond the terrain (64 m)
  assert.equal(heightAt(on, x, z), terrainHeight(on.terrain!, x, z), 'none shown: the edge carries on');
  on.world!.show(tile, { size, heights });
  assert.ok(Math.abs(heightAt(on, x, z) - (75 - 3)) < 1e-3, 'above the map origin');
  assert.ok(Math.abs(heightAt(on, 10, 10) - slope(10, 10)) < 1e-4, 'the terrain where it is');
  const world = fieldWorld(on), out = touch();
  assert.equal(world.touchAt([x, 71.9, z], out).surface, 'grass');
  assert.equal(world.touchAt([r.x0 + 1, -3.1, z], out).surface, 'water');
  on.world!.hide(tile);
  assert.equal(heightAt(on, x, z), terrainHeight(on.terrain!, x, z));
});
