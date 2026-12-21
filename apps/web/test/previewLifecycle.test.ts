import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/render/preview.ts', import.meta.url), 'utf8');
const tree = ts.createSourceFile('preview.ts', source, ts.ScriptTarget.Latest, true);
let disposeSource = '';
function visit(node: ts.Node) {
  if (ts.isMethodDeclaration(node) && node.name.getText(tree) === 'dispose') {
    disposeSource = '(' + node.getText(tree).replace('async dispose()', 'async function()') + ')';
  }
  ts.forEachChild(node, visit);
}
visit(tree);
assert.ok(disposeSource, 'preview exposes its disposal method');
const js = ts.transpileModule(disposeSource, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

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
