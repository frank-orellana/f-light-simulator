import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadVrBoards, saveVrBoards } from '../src/platform/vrBoards.ts';

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => { stored.set(k, v); },
      removeItem: (k: string) => { stored.delete(k); },
    },
  });
});

test('VR boards come back where they were put, and none once cleared', () => {
  const places = { card: { at: [0.1, -0.2, 0.6] as [number, number, number], tilt: 0.4, yaw: -0.3 } };
  saveVrBoards(places);
  assert.deepEqual(loadVrBoards(), places);
  saveVrBoards({});
  assert.equal(stored.size, 0);
  assert.deepEqual(loadVrBoards(), {});
});

test('a damaged place is left out, the others kept', () => {
  saveVrBoards({ radio: { at: [0, 0, 1], tilt: 0, yaw: 0 } });
  const [key] = stored.keys();
  const good = JSON.parse(stored.get(key)!);
  stored.set(key, JSON.stringify({ ...good, card: { at: [0, null, 1], tilt: 0, yaw: 0 }, readouts: null }));
  assert.deepEqual(Object.keys(loadVrBoards()), ['radio']);
  for (const bad of ['null', '{', '3']) {
    stored.set(key, bad);
    assert.deepEqual(loadVrBoards(), {});
  }
});
