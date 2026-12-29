import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragAim, isAhead, LOOK_DOWN, LOOK_RATE, LOOK_STAY, LOOK_UP, lookAhead, NORMAL_FOV, orbitSign, QUICK_UP, stepLook, turnedAim, turnLook } from '../src/look.ts';
import { inputsTaken } from '../src/auxGroups.ts';
import { readControls, type Binding } from '../src/input.ts';

test('looking around: held it turns and stays, round to the back, up only so far', () => {
  let look = stepLook(lookAhead(), 1, 0, 1);
  assert.ok(Math.abs(look.yaw - LOOK_RATE) < 1e-9, 'a quarter turn right in a second');
  look = stepLook(look, 0.1, 0, 1);
  assert.ok(Math.abs(look.yaw - LOOK_RATE) < 1e-9, 'centred (or nearly), it stays');
  look = stepLook(look, 1, 0, 1.5);
  assert.ok(look.yaw < 0 && Math.abs(Math.abs(look.yaw) - 3 * Math.PI / 4) < 1e-9, 'past the back, it comes round the other side');
  look = stepLook(look, 0, 1, 10);
  assert.equal(look.pitch, LOOK_UP);
});

test('left alone, the view stays a moment and then goes back to straight ahead', () => {
  const turned = stepLook(lookAhead(), -1, 1, 0.5);
  let look = turned;
  for (let t = 0; t < LOOK_STAY - 0.1; t += 1 / 60) look = stepLook(look, 0, 0, 1 / 60);
  assert.deepEqual([look.yaw, look.pitch], [turned.yaw, turned.pitch], 'still there');
  look = stepLook(look, -1, 0, 1 / 60);
  for (let t = 0; t < 1; t += 1 / 60) look = stepLook(look, 0, 0, 1 / 60);
  assert.ok(look.yaw < turned.yaw, 'turned again: the wait starts over');
  for (let t = 0; t < LOOK_STAY + 2; t += 1 / 60) look = stepLook(look, 0, 0, 1 / 60);
  assert.ok(isAhead(look), 'exactly ahead');
});

test('a hat drives looking sideways on its x and up on its y, both on its one channel', () => {
  const hat = (way: 'x' | 'y'): Binding => ({ channel: 4, rest: 9 / 7, min: -1, max: 1, sign: 1, hat: way });
  const m = { lookSide: hat('x'), lookUp: hat('y') };
  assert.deepEqual(inputsTaken('lookUp', { lookSide: hat('x') }), { channels: [], hats: ['4x'] }, 'its other way is free');
  assert.deepEqual(inputsTaken('lookUp', { yaw: hat('x') }), { channels: [], hats: ['4x'] }, 'beside a stick control as well');
  const right = readControls([0, 0, 0, 0, -1 + 2 * (2 / 7)], m).aux!; // right
  assert.equal(right.lookSide, 1);
  assert.equal(right.lookUp, 0);
  assert.equal(readControls([0, 0, 0, 0, -1], m).aux!.lookUp, 1, 'up');
  assert.equal(readControls([0, 0, 0, 0, 9 / 7], m).aux!.lookSide, 0, 'let go');
});

test('the player can keep the view where it was turned: it stays, and a new turn still moves it', () => {
  let look = stepLook(lookAhead(), 1, 0, 0.5, 'stay');
  const turned = look.yaw;
  look = stepLook(look, 0, 0, LOOK_STAY + 5, 'stay');
  assert.equal(look.yaw, turned, 'still turned long after');
  look = stepLook(look, -1, 0, 0.5, 'stay');
  assert.ok(Math.abs(look.yaw) < 1e-9, 'turned back by hand');
});

test('quick views snap to the side, the back or up while held, and straight ahead once let go', () => {
  const q = (side: number, up: number) => stepLook(lookAhead(), side, up, 1 / 60, 'quick');
  assert.equal(q(1, 0).yaw, Math.PI / 2, 'right');
  assert.equal(q(-1, 0).yaw, -Math.PI / 2, 'left');
  assert.equal(q(0, -1).yaw, Math.PI, 'back');
  assert.equal(q(1, -1).yaw, 0.75 * Math.PI, 'back over the right shoulder');
  assert.equal(q(0, 1).pitch, QUICK_UP, 'up');
  assert.ok(isAhead(stepLook(q(1, 0), 0, 0, 1 / 60, 'quick')), 'let go: ahead at once');
  assert.ok(isAhead(q(0.1, -0.1)), 'a stick resting a little off moves nothing');
});

test('turned by a finger it goes as far as the finger, within the limits, and then back as after a hat', () => {
  let look = turnLook(lookAhead(), 0.5, -0.2);
  assert.deepEqual(look, { yaw: 0.5, pitch: -0.2, still: 0 });
  assert.equal(turnLook(look, 0, 9).pitch, LOOK_UP);
  assert.equal(turnLook(look, 0, -9).pitch, LOOK_DOWN);
  assert.ok(turnLook(look, 3, 0).yaw < 0, 'round the back');
  look = stepLook(look, 0, 0, LOOK_STAY - 0.1);
  assert.equal(look.yaw, 0.5, 'a moment where it was put');
  for (let i = 0; i < 300; i++) look = stepLook(look, 0, 0, 1 / 60);
  assert.ok(isAhead(look));
});

test('an aim turned by the look: its angles added, the horizon level, never past straight up or down', () => {
  const out = { x: 0, y: 0, z: 0 };
  const at = (x: number, y: number, z: number, yaw: number, pitch: number) => {
    turnedAim(x, y, z, { yaw, pitch, still: 0 }, out);
    return { yaw: Math.atan2(out.x, out.z), pitch: Math.atan2(out.y, Math.hypot(out.x, out.z)), far: Math.hypot(out.x, out.y, out.z) };
  };
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`);
  const turned = at(30, 40, 0, 0.3, -0.2); // due east, up over a 3-4-5 triangle
  near(turned.yaw, Math.PI / 2 + 0.3);
  near(turned.pitch, Math.atan2(4, 3) - 0.2);
  near(turned.far, 50);
  near(at(0, 40, 30, 0, 1.2).pitch, 1.55);
  near(at(0, -40, 30, 0, -1.0).pitch, -1.55);
  near(at(0, 40, 30, 0, 1.2).yaw, 0); // still facing the same way, not over the top
});

test('a drag on a view that stands in one spot: the picture stays under the finger, whatever the lens', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`);
  for (const fov of [0.02, 0.8]) {
    const { right, up } = dragAim(-40, 25, fov, 800, 0);
    near(right, 40 * 2 * Math.tan(fov / 2) / 800);
    near(up, 25 * 2 * Math.tan(fov / 2) / 800);
  }
  assert.ok(dragAim(10, 0, 0.8, 800, 0).right < 0, 'dragged right, the view turns left');
  near(dragAim(10, 0, 0.8, 800, 1).right, dragAim(10, 0, 0.8, 800, 0).right / Math.cos(1));
  near(dragAim(10, 0, 0.8, 800, 1.55).right, dragAim(10, 0, 0.8, 800, 0).right / 0.3); // never a spin straight up
});

test('a drag round the aircraft turns the other way only on ground nearer than the aircraft', () => {
  // The camera 4 m behind the aircraft and 1.3 m above it, its sight so many degrees below the level.
  const down = (degrees: number) => ({ x: 0, y: -Math.sin(degrees * Math.PI / 180), z: Math.cos(degrees * Math.PI / 180) });
  const sign = (height: number, degrees: number) => orbitSign({ x: 0, y: height + 1.3, z: -4 }, down(degrees), { x: 0, y: height, z: 0 }, 0);
  assert.equal(sign(0.25, 30), -1, 'on the ground, the bottom of the picture: short of the aircraft');
  assert.equal(sign(0.25, 10), 1, 'on the ground, beyond the aircraft');
  assert.equal(sign(3, 30), 1, 'low: the ground there is already beyond it');
  assert.equal(sign(3, 60), -1, 'low, steeply down: short of it');
  assert.equal(sign(100, 30), 1, 'high: the ground is far beyond');
  assert.equal(sign(100, 80), 1, 'high, nearly straight down: still beyond');
  assert.equal(sign(0.25, -20), 1, 'above the horizon there is no ground');
  // Under the aircraft, looking up at it from 0.5 m over the ground.
  const low = { x: 0, y: 0.5, z: -3 }, up = { x: 0, y: 10, z: 0 };
  assert.equal(orbitSign(low, down(30), up, 0), -1, 'ground in front of the camera');
  assert.equal(orbitSign(low, down(-60), up, 0), 1, 'the sky');
  assert.equal(orbitSign(low, down(30), up, 2), 1, 'the camera under the plane taken for the ground: none to see');
  // Far to the side counts by how far towards the aircraft it is, not by its distance.
  assert.equal(orbitSign({ x: 0, y: 2, z: -4 }, { x: 2, y: -1, z: 1 }, { x: 0, y: 0.5, z: 0 }, 0), -1);
});

test('in the RC view the look controls turn by the lens, and quick views act as back', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`);
  const held = (mode: 'back' | 'quick', lens: number) => stepLook(lookAhead(), 1, 0, 0.1, mode, lens);
  near(held('back', NORMAL_FOV / 10).yaw, LOOK_RATE * 0.1 / 10);
  near(held('back', NORMAL_FOV * 2).yaw, LOOK_RATE * 0.1); // never faster than the other views
  near(held('quick', NORMAL_FOV / 10).yaw, LOOK_RATE * 0.1 / 10); // no snap to the side
  const letGo = stepLook(held('quick', NORMAL_FOV), 0, 0, 0.1, 'quick', NORMAL_FOV);
  near(letGo.yaw, LOOK_RATE * 0.1); // nor straight back: it stays a moment
});
