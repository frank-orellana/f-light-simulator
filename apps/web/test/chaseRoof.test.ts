// The chase camera where something is over the aircraft: in a tunnel, and under a bridge's deck.
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import { findAircraft } from '@f-light/core/aircraft';
import type { FieldMap, Structure } from '@f-light/core/map';
import { placeIn, roadAt, TUNNELS, tunnelWalls, vaultAt } from '@f-light/core/tunnels';
import { fieldWorld, touch, type World } from '@f-light/core/world';
import { tileOf, tileRect, WorldGround } from '@f-light/core/worldTiles';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : id, context) });
const { createCameraRig } = await import('../src/render/cameras.ts');

const FPS = 60, NO_FOV = { ground: 0, cockpit: 0, onboard: 0, chase: 0 };
type Place = [number, number, number];
/** Flies along these places, the nose along the way (or turned aside by `yaw`), and gives the camera's place in every frame. */
function flown(world: World, aircraft: string, places: readonly Place[], yaw = 0): Place[] {
  const scene = new Scene(new NullEngine({ renderWidth: 468, renderHeight: 836, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 4 })), plane = new TransformNode('plane', scene), look = findAircraft(aircraft)!.flight!.look;
  const solid = (x: number, y: number, z: number) => world.touchAt([x, y, z], touch()).depth > 0;
  const { camera, update } = createCameraRig(scene, plane, () => look, 'camera', (x, z, below) => world.heightAt(x, z, below), solid);
  const [a, b] = [places[0], places.at(-1)!];
  plane.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.atan2(b[0] - a[0], b[2] - a[2]) + yaw, 0, 0);
  return places.map((p) => {
    plane.position.set(...p);
    update('chase', 1 / FPS, NO_FOV);
    return camera.position.asArray() as Place;
  });
}
/** The most the camera moves against the aircraft from one frame to the next, m. */
const jump = (places: readonly Place[], seen: readonly Place[]) => Math.max(...seen.slice(1).map((c, i) => Math.hypot(...c.map((v, k) => v - places[i + 1][k] - (seen[i][k] - places[i][k])))));

const [tunnel] = TUNNELS, [mouth] = tunnel.mouths, origin = { lat: mouth[0] - 0.02, lon: mouth[1] + 0.01, elevation: 4 };
const ground = new WorldGround(origin), [b] = ground.bores, SIZE = 129;
/** A hill over it, up to 100 m. */
const hill = (x: number, z: number) => {
  const along = (x - b.x) * b.ux + (z - b.z) * b.uz, into = Math.min(along + 12, b.length + 12 - along);
  return Math.min(100, 50 + Math.max(0, into) * 1.2);
};
const middle = tileOf(mouth[0], mouth[1], 14);
for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
  const tile = { z: 14, x: middle.x + i, y: middle.y + j }, r = tileRect(origin, tile);
  ground.show(tile, { size: SIZE, heights: Float32Array.from({ length: SIZE * SIZE }, (_, k) => hill(r.x0 + (k % SIZE) / (SIZE - 1) * (r.x1 - r.x0), r.z0 + Math.floor(k / SIZE) / (SIZE - 1) * (r.z1 - r.z0))) });
}
const mapOf = (rest: object) => ({ structures: [], trees: [], hills: { from: 0, ramp: 1, height: 0 }, start: [0, 0, 0], ...rest }) as unknown as FieldMap;
const inHill = fieldWorld(mapOf({ origin, world: ground }));
ground.setSolids('tunnel', tunnelWalls(b, (x, z) => ground.heightAt(x, z)!).solids);

for (const [aircraft, up, aside] of [['cadet', 4.5, 0], ['cadet', 8.5, 0], ['cadet', 1, 9], ['whoop', 2, -7], ['tourer', 3, 0]] as const) {
  test(`the ${aircraft} is followed through a tunnel, ${up} m up and ${aside} m aside`, () => {
    const places: Place[] = [];
    for (let s = -40; s < b.length + 40; s += 15 / FPS) { const [x, z] = placeIn(b, s, aside); places.push([x, roadAt(b, s) + up, z]); }
    const seen = flown(inHill, aircraft, places);
    for (const [x, y, z] of seen) {
      const along = (x - b.x) * b.ux + (z - b.z) * b.uz, across = (z - b.z) * b.ux - (x - b.x) * b.uz, over = y - roadAt(b, along);
      if (along < 0 || along > b.length) continue;
      assert.ok(Math.abs(across) < tunnel.width / 2 && over > 0 && over < vaultAt(b, across), `${along.toFixed(1)} m in: ${across.toFixed(1)} across, ${over.toFixed(1)} up`);
    }
    assert.ok(jump(places, seen) < 0.6, `moves by ${jump(places, seen)} m in a frame`);
  });
}

test('turned across in a tunnel, the camera stays before its wall, and still', () => {
  const [x, z] = placeIn(b, 80, 8.5), places = Array.from({ length: 200 }, (): Place => [x, roadAt(b, 80) + 3, z]);
  for (const yaw of [Math.PI / 2, -Math.PI / 2]) {
    const seen = flown(inHill, 'cadet', [...places, [x + b.ux, places[0][1], z + b.uz]], yaw).slice(0, 200);
    for (const [cx,, cz] of seen) assert.ok(Math.abs((cz - b.z) * b.ux - (cx - b.x) * b.uz) < tunnel.width / 2);
    assert.ok(jump(places.slice(100), seen.slice(100)) < 0.02, `${jump(places.slice(100), seen.slice(100))}`);
  }
});

const deck = { kind: 'building', x: 0, z: 0, width: 30, length: 60, heading: 0, bottom: 5, top: 6, surface: 'concrete' } as unknown as Structure;
test('under a deck the camera stays under it, over it above it, and in the open where it always was', () => {
  const world = fieldWorld(mapOf({ structures: [deck] })), open = fieldWorld(mapOf({})), way = (y: number) => Array.from({ length: 480 }, (_, i): Place => [0, y, -60 + i / 4]);
  const under = flown(world, 'cadet', way(4.5));
  for (const [, y, z] of under) if (Math.abs(z) < 30) assert.ok(y < 5, `${y} m up at ${z}`);
  // Down at once, as the deck comes over it, and up again slowly.
  const out = under.findIndex(([, , z]) => z > 0);
  assert.ok(jump(way(4.5).slice(out), under.slice(out)) < 0.1);
  for (const [, y, z] of flown(world, 'cadet', way(7))) if (Math.abs(z) < 30) assert.ok(y > 6);
  assert.deepEqual(flown(world, 'cadet', way(20)), flown(open, 'cadet', way(20)));
});
