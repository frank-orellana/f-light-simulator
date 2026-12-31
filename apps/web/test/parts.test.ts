import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { partOf } from '../e2e/parts.ts';

const named = (count: number) => ['screen menu again in VR', 'screen settings', ...Array.from({ length: count }, (_, i) => `screen ${i}`)].map((name) => ({ name }));

test('shared among machines, every run is on one of them, and on no other', () => {
  for (const runs of [named(3), named(16), named(20)]) {
    for (const count of [1, 2, 3, 5]) {
      const shared = Array.from({ length: count }, (_, i) => partOf(runs, `${i + 1}/${count}`));
      assert.deepEqual(shared.flat().map((r) => r.name).sort(), runs.map((r) => r.name).sort(), `${runs.length} runs in ${count} parts`);
      if (runs.length > 10) assert.ok(shared.every((part) => part.length), 'no machine has nothing to do');
    }
  }
});

test('a part that is not there is refused', () => {
  for (const part of ['0/3', '4/3', '2', '1/0', 'x/3', '']) assert.throws(() => partOf(named(3), part), /Not a part/);
});

test('GitHub has a machine for every part, of the screens in Chromium and in Firefox and of the flights', () => {
  const workflow = readFileSync(new URL('../../../.github/workflows/check.yml', import.meta.url), 'utf8');
  for (const which of ['browser: chromium', 'browser: firefox', 'play: flights']) {
    const parts = [...workflow.matchAll(new RegExp(`${which}, part: (\\d+)/(\\d+)`, 'g'))].map(([, part, of]) => [Number(part), Number(of)]);
    assert.ok(parts.length > 1, which);
    assert.deepEqual(parts, parts.map((_, i) => [i + 1, parts.length]), which);
  }
});
