// What pnpm smoke maps says WebGL holds: a picture painted again and again is no more than it was.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countWebgl, type Held } from './countWebgl.ts';

const TEXTURE = 0x0de1, RGBA = 0x1908, RGBA8 = 0x8058, MB = 2 ** 20;

test('a texture counts once, however often it is painted', () => {
  const names = ['activeTexture', 'bindTexture', 'deleteTexture', 'texStorage2D', 'texStorage3D', 'texImage2D', 'texImage3D', 'compressedTexImage2D', 'generateMipmap',
    'bindBuffer', 'deleteBuffer', 'bufferData', 'deleteProgram'];
  class Canvas extends EventTarget {
    getContext() { return Object.fromEntries([...names.map((name) => [name, () => undefined]), ...['createTexture', 'createBuffer', 'createProgram'].map((name) => [name, () => ({})])]); }
  }
  Object.assign(globalThis, { HTMLCanvasElement: Canvas });
  countWebgl();
  const gl = (new Canvas().getContext as (kind: string) => unknown).call(new Canvas(), 'webgl2') as WebGL2RenderingContext;
  const held = () => (globalThis as unknown as { __held: () => Held }).__held().textureMB;
  const near = (mb: number) => { assert.ok(Math.abs(held() - mb) < 0.01, `${held()} MB, not ${mb}`); };

  const stored = gl.createTexture();
  gl.bindTexture(TEXTURE, stored);
  gl.texStorage2D(TEXTURE, 11, RGBA8, 1024, 1024);
  for (let i = 0; i < 50; i++) gl.generateMipmap(TEXTURE);
  near(4 * 4 / 3);

  gl.bindTexture(TEXTURE, gl.createTexture());
  for (let i = 0; i < 50; i++) {
    gl.texImage2D(TEXTURE, 0, RGBA, 512, 512, 0, RGBA, 0x1401, null);
    gl.generateMipmap(TEXTURE);
  }
  near(5 * 4 / 3);

  gl.bindTexture(TEXTURE, gl.createTexture());
  for (let i = 0; i < 3; i++) for (const [level, bytes] of [[0, MB], [1, MB / 4]]) gl.compressedTexImage2D(TEXTURE, level, 0x93b0, 1024 >> level, 1024 >> level, 0, new Uint8Array(bytes));
  near(5 * 4 / 3 + 1.25);

  gl.deleteTexture(stored);
  near(4 / 3 + 1.25);
});
