import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placesBase } from '../src/platform/placesBase.ts';

test('a benchmark build streams scenery when played or measuring a map, not in the fixed run', () => {
  const served = (search: string) => placesBase('places-dev', 'bench', false, search);
  assert.equal(served(''), 'places-dev'); // --serve, opened to be played
  assert.equal(served('?bench=all'), '');
  assert.equal(served('?bench=manual&map=marshfield'), 'places-dev');
  assert.equal(placesBase(undefined, 'bench', false, '?bench=manual'), '');
  assert.equal(placesBase(undefined, 'bench', false, '?bench=manual&map=kbos'), 'places-dev');
  assert.equal(placesBase(undefined, 'bench', false, '?debug=1'), ''); // --menu: built with no address
});

test('other builds stream from the address they were made with, the dev server from this computer', () => {
  assert.equal(placesBase(undefined, 'development', true, '?bench=1'), 'places-dev');
  assert.equal(placesBase(' https://tiles.example ', 'production', false, '?bench=1&map=x'), 'https://tiles.example');
  assert.equal(placesBase(undefined, 'production', false, '?map=x'), '');
});
