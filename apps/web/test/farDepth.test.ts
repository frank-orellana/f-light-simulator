// The cameras' near planes and far end (render/cameras.ts) against the ground's depth offset (render/groundOffset.ts):
// ground pushed past the far end, or all to one depth, lets what lies behind a hill show through it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AEROWAY_REACH } from '@f-light/core/startTiles';

const source = (name: string) => readFileSync(new URL(`../src/render/${name}.ts`, import.meta.url), 'utf8');
const number = (file: string, pattern: RegExp) => Number(pattern.exec(source(file))![1].replaceAll('_', ''));

const far = number('cameras', /FAR_END = ([\d_]+)/), haze = number('scene', /fogEnd = (\d+)/);
const units = number('worldTerrain', /WORLD_BACK = (\d+)/), wholeTo = number('groundOffset', /WHOLE_TO = (\d+)/);

/** The steps of a 24-bit depth buffer left to the far end where the world's ground is drawn, z metres away: as in the shader. */
function stepsLeft(z: number, near: number) {
  const steps = (near / z) * (far - z) / (far - near) * 2 ** 24;
  return steps - Math.min(units * Math.min(1, wholeTo / z) ** 2, steps / 2);
}

// 0.01: FPV landed in a headset, or with something solid at the lens. 0.015: VR in an RC aircraft of 10 cm (0.15 m by its scale). 0.02: onboard. 0.05: an RC cockpit.
for (const near of [0.01, 0.015, 0.02, 0.05]) {
  test(`ground farther away lies deeper out to the haze's end, with a near plane of ${near} m`, () => {
    const least = near < 0.015 ? 0.4 : 1;
    for (let z = 500; z < haze; z += 1000) {
      const step = stepsLeft(z, near) - stepsLeft(z + 1000, near);
      assert.ok(step >= least, `${z} m: ${step} steps before what is 1 km farther`);
    }
    assert.ok(stepsLeft(haze, near) > 1);
  });
}

test('the ground keeps its whole offset as far as aeroways lie on it', () => {
  assert.equal(wholeTo, AEROWAY_REACH);
});
