// A component that reads values changing every frame may render every frame, and a plain
// <select> in it then flickers while open and loads the computer, worst in Firefox. It came back
// three times: such a component uses ui/Dropdown.vue instead.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src', import.meta.url));
const live = /from '[^']*\/(live|movedInputs)'/;

test('components that read live values have no plain <select>', () => {
  const readers = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.vue'))
    .map((f) => ({ f, text: readFileSync(join(src, f), 'utf8') })).filter(({ text }) => live.test(text));
  assert.ok(readers.length > 5, 'finds the components');
  assert.deepEqual(readers.filter(({ text }) => /<select[\s>]/.test(text)).map(({ f }) => f), []);
});
