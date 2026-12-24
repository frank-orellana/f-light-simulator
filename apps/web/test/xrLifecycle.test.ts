import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

test('failed VR entry releases the experience and preserves the rejection', async () => {
  const rejection = new Error('Headset declined the session');
  let disposed = 0;
  const xr = { dispose() { disposed++; }, baseExperience: { async enterXRAsync() { throw rejection; } } };
  const source = readFileSync(new URL('../src/render/xr.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: { enterVr?: (scene: object, remotes: null, onEnd: () => void) => Promise<unknown> } = {};
  runInNewContext(js, {
    exports,
    require: (id: string) => {
      if (id.includes('webXRDefaultExperience')) return { WebXRDefaultExperience: { CreateAsync: async () => xr } };
      if (id.includes('webXRManagedOutputCanvas')) return { WebXRManagedOutputCanvasOptions: { GetDefaults: () => ({ canvasOptions: {} }) } };
      if (id === './multiview') return { drawEyesTogether() {} };
      if (id === './xrBoard') return { createXrBoard() { assert.fail('No board before entry succeeds'); } };
      throw new Error('Unexpected import ' + id);
    },
  });
  await assert.rejects(exports.enterVr!({ activeCamera: null, getEngine: () => ({}) }, null, () => assert.fail('No session ended')), error => error === rejection);
  assert.equal(disposed, 1);
});
