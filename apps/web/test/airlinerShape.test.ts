import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airlinerShape, type AirlinerKind } from '../src/render/airlinerShape.ts';

test('a parked airliner is one mesh: plainer the farther, with a part that takes each one\'s own paint', () => {
  const kinds: AirlinerKind[] = ['far', 'narrow low', 'narrow high'];
  const corners = kinds.map((kind) => {
    const { positions, normals, colors, indices } = airlinerShape(kind), count = positions.length / 3;
    assert.equal(normals.length, 3 * count, kind);
    assert.equal(colors.length, 4 * count, kind);
    assert.ok(indices.length && indices.every((i) => i < count), kind);
    const painted = Array.from({ length: count }, (_, i) => colors[4 * i] < 0).filter(Boolean).length;
    assert.ok(painted && painted < count, kind);
    return count;
  });
  assert.ok(corners[0] < corners[1] && corners[1] < corners[2]);
});
