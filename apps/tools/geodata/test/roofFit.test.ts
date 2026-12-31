import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Box } from '../src/place/footprints.ts';
import { fitRoofs, type RoofFit } from '../src/place/roofFit.ts';
import { random } from '../src/place/simCore.ts';

const GROUND = 3.4;
type Roof = (across: number, along: number) => number;

/** Eight points a m² on a roof over a box, as a scan has them: a few cm off. */
function scan(box: Box, roof: Roof, noise = 0.03): number[] {
  const rand = random(7), out: number[] = [], sin = Math.sin(box.heading), cos = Math.cos(box.heading);
  for (let i = 0; i < 8 * box.width * box.length; i++) {
    const across = (rand() - 0.5) * box.width, along = (rand() - 0.5) * box.length;
    out.push(box.x + across * cos + along * sin, box.z - across * sin + along * cos, GROUND + roof(across, along) + noise * (rand() + rand() + rand() - 1.5) * 2);
  }
  return out;
}
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) < by, `${what}: ${a}, not ${b}`);
const is = (fit: RoofFit, shape: RoofFit['shape'], eave: number, ridge: number) => {
  assert.equal(fit.shape, shape);
  near(fit.eave, eave, 0.12, 'eaves');
  near(fit.eave + fit.rise, ridge, 0.12, 'ridge');
};
const hangar: Box = { x: -240, z: -54, width: 18, length: 30, heading: 0.8 };
const gable = (half: number, eave: number, rise: number): Roof => (across) => eave + rise * (1 - Math.abs(across) / half);

test('a gable along the length, and one across it: its box is turned', () => {
  const [along, ...none] = fitRoofs(hangar, scan(hangar, gable(9, 5, 1.2)), GROUND);
  assert.equal(none.length, 0);
  is(along, undefined, 5, 6.2);
  assert.deepEqual(along.box, hangar);
  const [turned] = fitRoofs(hangar, scan(hangar, (_, z) => 5 + 3 * (1 - Math.abs(z) / 15)), GROUND);
  is(turned, undefined, 5, 8);
  assert.deepEqual([turned.box.width, turned.box.length], [30, 18]);
  near(turned.box.heading, 0.8 + Math.PI / 2, 1e-9, 'heading');
});

test('a flat roof has no rise', () => {
  const [flat] = fitRoofs(hangar, scan(hangar, () => 4.2), GROUND);
  is(flat, undefined, 4.2, 4.2);
  assert.equal(flat.rise, 0);
});

test('a lean-to: its high side is its +x, whichever way it falls', () => {
  for (const [way, turn] of [[1, 0], [-1, Math.PI]]) {
    const [lean] = fitRoofs(hangar, scan(hangar, (across) => 4 + way * across / 9), GROUND);
    is(lean, 'lean', 3, 5);
    near(lean.box.heading, 0.8 + turn, 1e-9, 'heading');
  }
  const [end] = fitRoofs(hangar, scan(hangar, (_, along) => 4 + along / 15), GROUND);
  is(end, 'lean', 3, 5);
  near(end.box.heading, 0.8 + Math.PI / 2, 1e-9, 'heading');
});

test('an arch: a hut that is half a circle', () => {
  const hut: Box = { ...hangar, width: 12 };
  const [round] = fitRoofs(hut, scan(hut, (across) => Math.sqrt(36 - across * across)), GROUND);
  assert.equal(round?.shape, 'round');
  near(round.eave + round.rise, 6, 0.2, 'top');
  near(round.eave, 0, 0.4, 'foot');
});

test('a tree over a corner and a chimney do not bend a roof', () => {
  const rand = random(3), roof: Roof = (across, along) => (across > 2 && along > 7 && rand() < 0.8 ? 8 + 6 * rand()
    : Math.hypot(across, along) < 0.6 ? 9 : gable(9, 5, 1.2)(across, along));
  const [fit, ...none] = fitRoofs(hangar, scan(hangar, roof), GROUND);
  assert.equal(none.length, 0);
  is(fit, undefined, 5, 6.2);
});

test('an outline that is off: the box moves so that its ridge is in the middle', () => {
  const [fit] = fitRoofs(hangar, scan(hangar, (across) => gable(9, 4, 4)(across - 1, 0)), GROUND);
  near(Math.hypot(fit.box.x - hangar.x, fit.box.z - hangar.z), 1, 0.15, 'moved');
  near(fit.eave + fit.rise, 8, 0.2, 'ridge');
});

test('two buildings in one outline are cut apart', () => {
  const box: Box = { ...hangar, width: 12, length: 26 };
  const fits = fitRoofs(box, scan(box, (across, along) => (along < 3 ? gable(6, 5, 3)(across, along) : 3.2)), GROUND);
  assert.equal(fits.length, 2);
  is(fits[0], undefined, 5, 8);
  is(fits[1], undefined, 3.2, 3.2);
  near(fits[0].box.length, 16, 0.8, 'the long one');
});

test('too few points, a tree top or a half-seen roof say nothing', () => {
  const points = scan(hangar, gable(9, 5, 1.2)), rand = random(5);
  assert.deepEqual(fitRoofs(hangar, points.slice(0, 90), GROUND), []);
  assert.deepEqual(fitRoofs(hangar, scan(hangar, () => 3 + 12 * rand()), GROUND), []);
  assert.deepEqual(fitRoofs(hangar, [], GROUND), []);
});

test('a corner of many small roofs does not lose a building its main ones; a building of nothing else is not believed', () => {
  const bumps: Roof = (across, along) => 3 + 2.5 * Math.abs(Math.sin(1.7 * across) * Math.sin(1.9 * along));
  const house: Box = { ...hangar, width: 14, length: 24 };
  const wings: Roof = (across, along) => (along < 1 ? gable(7, 4.5, 5)(across, 0) : along > 6 && across > -1 ? bumps(across, along)
    : across <= -1 ? 4 + 0.3 * (across + 7) : 3.5 + 0.8 * (along - 1));
  const corner = fitRoofs(house, scan(house, wings), GROUND);
  assert.equal(corner.length, 4);
  near(corner[0].eave + corner[0].rise, 9.5, 0.3, 'ridge');
  assert.deepEqual(fitRoofs(house, scan(house, bumps), GROUND), []);
});
