import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, updated, type Faults } from '../e2e/layoutFaults.ts';

const known: Faults = { 'menu: small: a': ['en 360x640', 'es 360x640'], 'menu: cut: b': ['es 360x640'] };
const all = () => true;

test('only what is not listed for that size and language is new', () => {
  const found: Faults = { 'menu: small: a': ['en 360x640', 'es 360x640', 'es 844x390'], 'menu: cut: b': ['es 360x640'], 'menu: covered: c': ['en 360x640'] };
  assert.deepEqual(compare(known, found, all), { fresh: [{ fault: 'menu: small: a', at: 'es 844x390' }, { fault: 'menu: covered: c', at: 'en 360x640' }], gone: [] });
});
test('a fault that is gone is told only where it was looked for', () => {
  const found: Faults = { 'menu: small: a': ['en 360x640'] };
  assert.deepEqual(compare(known, found, all).gone, [{ fault: 'menu: small: a', at: 'es 360x640' }, { fault: 'menu: cut: b', at: 'es 360x640' }]);
  assert.deepEqual(compare(known, found, (_, at) => at.startsWith('en')).gone, []);
});
test('put right, the list keeps what was not looked at', () => {
  assert.deepEqual(updated(known, { 'menu: covered: c': ['en 360x640'] }, (_, at) => at.startsWith('en')), {
    'menu: covered: c': ['en 360x640'], 'menu: cut: b': ['es 360x640'], 'menu: small: a': ['es 360x640'],
  });
});
