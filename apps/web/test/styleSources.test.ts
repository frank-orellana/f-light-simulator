import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('a style of another file holds no rules of its own: Vue leaves them out without a word', () => {
  const src = fileURLToPath(new URL('../src', import.meta.url));
  const lost = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.vue'))
    .filter((f) => /<style[^>]*\ssrc="[^"]*"[^>]*>\s*[^\s<]/.test(readFileSync(join(src, f), 'utf8')));
  assert.deepEqual(lost, []);
});
