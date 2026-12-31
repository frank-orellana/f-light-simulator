// Babylon's shader processing breaks a line at each `;`, also in a comment: what follows it there becomes code, and the shader
// does not compile. Types and the other tests do not see it, only a picture of the game does.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const BROKEN = /^\s*(?:(?:flat|centroid|const|in|out|varying|uniform|attribute|highp|mediump|lowp)\s+)*(?:void|bool|u?int|float|[iub]?vec[234]|mat[234]|sampler\w+)\s[^/]*;\s*\/\/.*;/;

test('no comment after a line of shader code has a semicolon', () => {
  assert.match('varying vec4 vWood; // the light; how far up', BROKEN);
  const src = join(import.meta.dirname, '../src');
  const found = globSync('**/*.{ts,fx,glsl}', { cwd: src }).flatMap((file) => readFileSync(join(src, file), 'utf8').split('\n')
    .flatMap((line, i) => BROKEN.test(line) ? [`${file}:${i + 1} ${line.trim()}`] : []));
  assert.deepEqual(found, []);
});
