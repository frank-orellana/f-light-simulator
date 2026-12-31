import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (id, context, next) => next(/^@babylonjs\/.*(?<!\.js)$/.test(id) ? `${id}.js` : id, context) });
const { drawRuns, Room } = await import('../src/render/pool.ts');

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

test('A headset\'s picture is cleared before many meshes are drawn in one call, not after', () => {
  const calls: string[] = [];
  const engine = {
    _gl: { getExtension: () => ({ multiDrawElementsWEBGL: () => calls.push('draw') }) },
    _lazyClearPending: true,
    _lazyClearBeforeDraw: () => calls.push('clear'),
    applyStates() {}, _reportDrawCall() {},
  };
  const args = [{ getIndexBuffer: () => ({ is32Bits: false }) }, Int32Array.of(0), Int32Array.of(3), 1] as unknown;
  drawRuns(engine as never, ...args as [never, Int32Array, Int32Array, number]);
  assert.deepEqual(calls, ['clear', 'draw']);
});
