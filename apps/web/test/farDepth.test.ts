// The cameras' far end (render/cameras.ts) against the ground's depth offset (render/worldTerrain.ts): ground pushed
// past the far end is all at one depth, and what lies behind a hill shows through it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (name: string) => readFileSync(new URL(`../src/render/${name}.ts`, import.meta.url), 'utf8');
const number = (file: string, pattern: RegExp) => Number(pattern.exec(source(file))![1].replaceAll('_', ''));

test('the farthest ground in the haze keeps a depth of its own, from an RC cockpit', () => {
  const far = number('cameras', /FAR_END = ([\d_]+)/), haze = number('scene', /fogEnd = (\d+)/);
  const units = number('worldTerrain', /zOffsetUnits = (\d+)/), near = number('cameras', /view === 'cockpit' \? ([\d.]+)/);
  const depth = (z: number) => far / (far - near) * (1 - near / z); // 0 at the near plane, 1 at the far end
  assert.ok(depth(haze) + units / 2 ** 24 < 1, `${(1 - depth(haze)) * 2 ** 24} steps left, ${units} needed`);
});
