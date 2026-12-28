import assert from 'node:assert/strict';
import { test } from 'node:test';

const load = async (start: number) => await import(`../src/platform/under13.ts?start=${start}`) as typeof import('../src/platform/under13.ts');

test('"I\'m under 13" stays through a restart, until somebody else uses the device', async () => {
  const kept = new Map<string, string>();
  Object.assign(globalThis, { localStorage: {
    getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); },
  } });
  const first = await load(1);
  assert.equal(first.under13.value, false);
  first.setUnder13(true);
  const second = await load(2);
  assert.equal(second.under13.value, true);
  second.setUnder13(false);
  assert.equal((await load(3)).under13.value, false);
  assert.equal(kept.size, 0);
});

test('where storage is blocked it holds until the game closes', async () => {
  const blocked = () => { throw new Error('blocked'); };
  Object.assign(globalThis, { localStorage: { getItem: blocked, setItem: blocked, removeItem: blocked } });
  const { under13, setUnder13 } = await load(4);
  assert.equal(under13.value, false);
  setUnder13(true);
  assert.equal(under13.value, true);
});
