import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : id, context) });
const { Room } = await import('../src/render/pool.ts');

test('Room given back is joined with the free room beside it, so all of it can be taken again', () => {
  const room = new Room(100);
  const [a, b, c] = [room.take(30), room.take(30), room.take(40)];
  assert.deepEqual([a, b, c], [0, 30, 60]);
  assert.equal(room.take(1), undefined);
  room.give(0, 30);
  room.give(60, 40);
  assert.equal(room.take(41), undefined); // two parts, the one between still taken
  room.give(30, 30);
  assert.equal(room.take(100), 0);
});
