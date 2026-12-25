import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUX_GROUP_NAMES, AUX_GROUPS, auxGroup, canShareInput, inputsTaken, inputUser, mappingOf } from '../src/auxGroups.ts';
import { AUX_NAMES, readControls, type AuxName, type Binding, type Mapping } from '../src/input.ts';

const sw = (channel: number): Binding => ({ channel, rest: 0, min: -1, max: 1, sign: 1 });

test('every switch and lever is in exactly one group', () => {
  const listed = AUX_GROUP_NAMES.flatMap((g) => [...AUX_GROUPS[g]]);
  assert.deepEqual([...listed].sort(), [...AUX_NAMES].sort());
  assert.equal(auxGroup('turtle'), 'drones');
  assert.equal(auxGroup('brake'), 'airplanes');
  assert.equal(auxGroup('flightMode'), 'all');
});

test('only controls of different aircraft may share an input', () => {
  assert.ok(canShareInput('flaps', 'turtle'));
  assert.ok(canShareInput('collective', 'flaps'));
  assert.ok(!canShareInput('flaps', 'brake')); // the same aircraft
  assert.ok(!canShareInput('arm', 'turtle'));
  assert.ok(!canShareInput('flightMode', 'turtle')); // All: every aircraft
  assert.ok(!canShareInput('reset', 'flaps')); // the simulator's, every aircraft
});

test('assigning skips only the inputs a control may not share', () => {
  const mapping: Mapping = { flightMode: sw(4), arm: sw(5), turtle: sw(6), brake: sw(7), reset: sw(8) };
  const channels = (name: AuxName, m = mapping) => inputsTaken(name, m).channels.sort();
  assert.deepEqual(channels('flaps'), [4, 7, 8]);
  assert.deepEqual(channels('turtle'), [4, 5, 8]);
  assert.deepEqual(channels('flightMode'), [5, 6, 7, 8]);
  // The sticks' too, and both buttons of a pair: one side of a d-pad is not free.
  assert.deepEqual(channels('lookUp', { yaw: sw(0), lookSide: { ...sw(2), opposite: sw(1) } }), [0, 1, 2]);
});

test('one switch drives a control of each aircraft', () => {
  const mapping: Mapping = { flaps: { channel: 4, rest: 0, min: 0, max: 1, sign: 1 }, turtle: sw(4) };
  const aux = readControls([0, 0, 0, 0, 1], mapping).aux!;
  assert.equal(aux.flaps, 1);
  assert.equal(aux.turtle, 1);
});

test('inputUser names the control that keeps an input, and not one that may share it', () => {
  const b = (channel: number): Binding => ({ channel, rest: 0, min: 0, max: 1, sign: 1 });
  const m: Mapping = { yaw: { ...b(4), opposite: b(5) }, turtle: b(6), flightMode: { ...b(7), each: [7, 8] } };
  assert.equal(inputUser('flaps', b(5), m), 'yaw');
  assert.equal(inputUser('flaps', b(8), m), 'flightMode');
  assert.equal(inputUser('flaps', b(6), m), undefined, 'a drone\'s and an airplane\'s');
  assert.equal(inputUser('throttle', b(6), m), 'turtle');
  assert.equal(inputUser('yaw', b(4), m), undefined, 'its own');
});

test('mappingOf keeps the sticks, what every aircraft uses and one kind\'s own', () => {
  const mapping: Mapping = { roll: sw(0), flightMode: sw(4), turtle: sw(5), flaps: sw(5), throttleHold: sw(6), reset: sw(7) };
  assert.deepEqual(Object.keys(mappingOf('airplanes', mapping)), ['roll', 'flightMode', 'flaps', 'reset']);
  assert.deepEqual(Object.keys(mappingOf('drones', mapping)), ['roll', 'flightMode', 'turtle', 'reset']);
});
