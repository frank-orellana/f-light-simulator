import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/render/preview.ts', import.meta.url), 'utf8');
// The method alone, from its name to the brace that closes it at the same indent.
const [, indent, body] = source.match(/^( +)async dispose\(\) (\{\n[\s\S]*?\n\1\})/m) ?? [];
assert.ok(indent, 'preview exposes its disposal method');
const js = stripTypeScriptTypes(`(async function() ${body})`);

for (const ready of [true, false]) {
  test('preview releases its engine when the lighting texture ' + (ready ? 'is ready' : 'never becomes ready'), async () => {
    let elapsed = 0, disposed = 0, stopped = 0, restored = 0;
    const dispose = runInNewContext(js, {
      shown: 0, models: new Map(),
      engine: { stopRenderLoop() { stopped++; }, dispose() { disposed++; } },
      scene: { isDisposed: false, environmentBRDFTexture: { isReady: () => ready } },
      performance: { now: () => elapsed },
      setTimeout: (fn: () => void, ms: number) => { elapsed += ms; fn(); },
      EngineStore: { Instances: [{ scenes: [{ floatingOriginMode: true }] }] },
      OverrideMatrixFunctions: () => { restored++; },
    });
    await dispose();
    assert.equal(stopped, 1);
    assert.equal(disposed, 1);
    assert.equal(restored, 1);
    assert.equal(ready ? elapsed === 0 : elapsed >= 2000 && elapsed < 2100, true);
  });
}
