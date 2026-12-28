// A seaplane on its floats (floats.ts): at rest, taxiing, over the hump, landing, and what breaks it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFlightModel, findAircraft, TOURER, TOURER_FLOATS } from '../src/aircraft.ts';
import { ComponentAirplane } from '../src/airplane.ts';
import type { Controls } from '../src/input.ts';
import { fromAxisAngle, rotate } from '../src/math.ts';
import { heightAt, insideField, waterDepth, withTerrain } from '../src/map.ts';
import { MARSHFIELD } from '../src/marshfield.ts';
import { fieldMapFromManifest } from '../src/place.ts';
import { FlightSession } from '../src/session.ts';
import { heightFrom, startPoints, usualStart } from '../src/starts.ts';
import { decodeTerrain } from '../src/terrain.ts';
import { TOWN_AIRFIELD } from '../src/town.ts';
import type { World } from '../src/world.ts';

const DT = 1 / 240;
/** Still water, waterDepth deep; land from z = shore on. */
const sea = (waterDepth = 3, shore = Infinity): World => ({
  heightAt: () => 0,
  touchAt: (p, out) => {
    const wet = p[2] < shore;
    out.depth = -p[1];
    out.normal[0] = out.normal[2] = 0;
    out.normal[1] = 1;
    out.surface = wet ? 'water' : 'grass';
    out.waterDepth = wet ? waterDepth : 0;
    return out;
  },
  air: () => ({ density: 1.225, wind: [0, 0, 0] }),
});
const afloat = () => {
  const plane = new ComponentAirplane(TOURER_FLOATS);
  plane.reset([0, 0, 0], 0, { afloat: true });
  return plane;
};
const nose = (m: ComponentAirplane) => rotate(m.state.orientation, [0, 0, 1]);
const pitch = (m: ComponentAirplane) => Math.asin(nose(m)[1]) * 180 / Math.PI;
const bank = (m: ComponentAirplane) => Math.asin(rotate(m.state.orientation, [1, 0, 0])[1]) * 180 / Math.PI;
const limit = (v: number) => Math.max(-1, Math.min(1, v));
/** Flown by hand: the wings level, the nose this high (degrees) and straight ahead. */
const hands = (m: ComponentAirplane, up: number): Controls => ({
  pitch: limit((up - pitch(m)) * 0.12 + m.state.rates[0] * 1.2), roll: limit(bank(m) * 0.04),
  yaw: limit(-2 * nose(m)[0] - m.state.rates[1]), throttle: 0,
});
function fly(m: ComponentAirplane, seconds: number, sticks: (t: number) => Partial<Controls>, world = sea()) {
  for (let i = 0; i < seconds * 240 && !m.state.crashed; i++) m.step({ roll: 0, pitch: 0, yaw: 0, throttle: 0, ...sticks(i * DT) }, DT, world, i * DT);
  return m.state;
}
/** Just over the water, sinking, sliding sideways, the nose this high. */
function arriving(speed: number, sink: number, up = 6, side = 0) {
  const m = new ComponentAirplane(TOURER_FLOATS);
  m.reset([0, 0, 0], 0, { agl: 2.3, speed });
  m.state.velocity[0] = side;
  m.state.velocity[1] = -sink;
  m.state.orientation = fromAxisAngle([1, 0, 0], -up * Math.PI / 180);
  return m;
}

test('floats: at rest it stays up, level across and a little nose up, and hardly moves', () => {
  const m = afloat(), from = m.state.position[1];
  const s = fly(m, 10, () => ({ aux: { engineStop: 1 } }));
  assert.ok(!s.crashed && s.onGround);
  assert.ok(Math.abs(s.position[1] - from) < 0.1, `${s.position[1]} from ${from}`);
  assert.ok(Math.abs(bank(m)) < 1 && pitch(m) > 1 && pitch(m) < 5, `${bank(m)} ${pitch(m)}`);
  assert.ok(Math.abs(s.velocity[1]) < 0.02 && Math.hypot(s.velocity[0], s.velocity[2]) < 0.5);
});

test('floats: it taxis at walking pace, and the water rudders turn it both ways', () => {
  for (const way of [1, -1]) {
    const m = afloat();
    fly(m, 15, () => ({ throttle: 0.2 }));
    assert.ok(m.state.velocity[2] > 2 && m.state.velocity[2] < 6, `${m.state.velocity[2]}`);
    const s = fly(m, 10, () => ({ throttle: 0.2, yaw: way }));
    assert.ok(!s.crashed && nose(m)[0] * way > 0.7, `${way}: ${nose(m)[0]}`);
  }
});

test('floats: the hump holds it back most before it planes, then it lifts off within 1 km', () => {
  const m = afloat(), gained: number[] = [];
  let last = 0;
  const s = fly(m, 60, (t) => {
    const v = m.state.velocity[2];
    if (Math.floor(t / 2) > gained.length) { gained.push(v - last); last = v; }
    return { ...hands(m, v > 27 ? 9 : 5), throttle: 1, aux: { flaps: 0.4 }, ...(t < 6 ? { pitch: 0.6 } : {}) };
  });
  assert.ok(!s.crashed && !s.onGround && s.position[1] > 15, `${s.position[1]}`);
  assert.ok(gained[0] > 2 * gained[4], 'slower to gain at the hump');
  // The water let go of it before 1 km.
  const again = afloat();
  let off = 0;
  fly(again, 60, (t) => {
    if (!off && t > 5 && !again.state.onGround && again.state.position[1] > 2.6) off = again.state.position[2];
    return { ...hands(again, again.state.velocity[2] > 27 ? 9 : 5), throttle: 1, aux: { flaps: 0.4 }, ...(t < 6 ? { pitch: 0.6 } : {}) };
  });
  assert.ok(off > 300 && off < 1000, `${off}`);
});

test('floats: a gentle landing slows down and floats; the same one on wheels ditches', () => {
  const m = arriving(30, 1);
  const s = fly(m, 40, () => ({ ...hands(m, 6), yaw: 0 }));
  assert.ok(!s.crashed && s.onGround && Math.hypot(s.velocity[0], s.velocity[2]) < 4);
  const wheels = new ComponentAirplane(TOURER);
  wheels.reset([0, 0, 0], 0, { agl: 2, speed: 30 });
  const ditched = fly(wheels, 10, () => ({}));
  assert.ok(ditched.crashed && ditched.inWater);
});

test('floats: hit hard, landed sideways or dug in, it crashes in the water', () => {
  for (const [what, m] of [['hard', arriving(30, 5)], ['sideways', arriving(30, 1, 6, 9)], ['nose down', arriving(36, 1, -14)]] as const) {
    const s = fly(m, 5, () => ({}));
    assert.ok(s.crashed && s.inWater, what);
    // And stays there: on its floats, or what is left of it.
    for (let i = 0; i < 240 * 15; i++) m.step({ roll: 0, pitch: 0, yaw: 0, throttle: 0 }, DT, sea());
    assert.ok(s.position.every(Number.isFinite) && s.position[1] > -3 && s.position[1] < 4, `${what}: ${s.position}`);
  }
});

test('floats: with an assist, the stick held anywhere from the middle back takes off, and a landing stays down', () => {
  for (const assist of ['easy', 'trainer', 'sport'] as const) {
    for (const back of [0, 0.3, 0.6, 1]) {
      const m = afloat();
      m.assist = assist;
      let off = 0;
      for (let t = 0; t < 60 && !off && !m.state.crashed; t += DT) {
        m.step({ roll: 0, pitch: back, yaw: 0, throttle: 1, aux: { flaps: 0.4 } }, DT, sea(), t);
        if (t > 5 && !m.state.onGround && m.state.position[1] > 3) off = m.state.position[2];
      }
      assert.ok(off > 300 && off < 1200, `${assist}, the stick ${back} back: off after ${off} m`);
    }
    const m = arriving(29, 0.8);
    m.assist = assist;
    const s = fly(m, 40, () => ({ pitch: 0.1 }));
    assert.ok(!s.crashed && s.onGround && Math.hypot(s.velocity[0], s.velocity[2]) < 4, `${assist}: ${s.velocity}`);
  }
});

test('floats: landed gently on grass or a runway they slide to a stop, whole; hard, it crashes; and it cannot take off there', () => {
  for (const speed of [25, 31]) for (const up of [2, 6]) {
    const m = arriving(speed, 0.6, up), s = fly(m, 20, () => ({}), sea(0, -Infinity));
    assert.ok(!s.crashed && s.onGround && Math.hypot(...s.velocity) < 0.5, `${speed} m/s, nose ${up}: ${s.velocity}`);
    assert.ok(s.position[2] > 30 && s.position[2] < 250, `slid ${s.position[2]} m`);
  }
  assert.ok(fly(arriving(30, 5), 5, () => ({}), sea(0, -Infinity)).crashed);
  const m = afloat();
  assert.ok(fly(m, 30, () => ({ throttle: 1, pitch: 0.3 }), sea(0, -Infinity)).velocity[2] < 5);
});

test('floats: run gently onto a beach it stops there, whole', () => {
  const m = afloat();
  const s = fly(m, 60, (t) => ({ throttle: t < 12 ? 0.2 : 0 }), sea(0.3, 30));
  assert.ok(!s.crashed && s.position[2] < 40 && Math.hypot(...s.velocity) < 0.3, `${s.position} ${s.velocity}`);
});

test('floats: its places are on level water with room ahead; on a map with none, it starts in the air', () => {
  const floats = findAircraft('floatplane')!, places = new URL('../../../apps/web/public/places/', import.meta.url);
  for (const id of ['marshfield', 'kbos']) {
    const json = (name: string) => JSON.parse(readFileSync(new URL(`${id}/${name}`, places), 'utf8'));
    const bytes = readFileSync(new URL(`${id}/terrain.bin`, places));
    const map = withTerrain(fieldMapFromManifest(json('place.json'), `places/${id}`, { water: json('water.json') }),
      decodeTerrain(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer));
    const points = startPoints(map, 'seaplane');
    assert.ok(points.length);
    assert.deepEqual(usualStart(map, 'seaplane')!.position, [points[0].x, 0, points[0].z]);
    // The height shown counts from the water there: afloat it is not under 0.
    assert.ok(Math.abs(heightAt(map, points[0].x, points[0].z) - heightFrom(map, 'seaplane', 0)) < 0.15, `${id}: from ${heightFrom(map, 'seaplane', 0)}`);
    for (const { id: place, x, z, heading } of points) for (let d = 0; d <= (place === 'charlesRiver' ? 1200 : 2000); d += 20) {
      const at = [x + Math.sin(heading) * d, z + Math.cos(heading) * d] as const, h = heightAt(map, ...at);
      assert.ok(Math.abs(h + map.origin!.elevation) < 0.15, `${id} ${place} ${d} m on: ${h}`);
      // The Charles is off the map's own water, on the world's tiles.
      if (place !== 'charlesRiver') assert.ok(waterDepth(map, ...at, h) > 1 && insideField(map, ...at), `${id} ${place} ${d} m on`);
    }
  }
  assert.ok(usualStart(TOWN_AIRFIELD, 'seaplane')!.spawn!.agl! > 0);
  // On land the height shown counts from where it started, also on ground below the map's height 0.
  assert.equal(heightFrom(TOWN_AIRFIELD, 'airplane', -7), -7);
  // Put there by the session, it floats at once: no drop from the height of wheels.
  const session = new FlightSession(MARSHFIELD, createFlightModel(floats.flight!));
  session.startAt = usualStart(MARSHFIELD, 'seaplane');
  session.reset();
  const from = session.aircraft.state.position[1];
  for (let i = 0; i < 240; i++) session.update(DT, { roll: 0, pitch: 0, yaw: 0, throttle: 0 }, true);
  const { crashed, onGround, position } = session.aircraft.state;
  assert.ok(!crashed && onGround && Math.abs(position[1] - from) < 0.1, `${position[1]} from ${from}`);
});
