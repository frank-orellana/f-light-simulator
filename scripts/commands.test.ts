// Every root command can be found: in the developer dashboard (dev-dashboard.json) and in docs/TOOLS.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

test('the dashboard describes every root command, and no other', () => {
  const { scripts: described } = JSON.parse(read('dev-dashboard.json')) as { scripts: Record<string, unknown> };
  assert.deepEqual(Object.keys(described).sort(), Object.keys(scripts).sort());
});

test('docs/TOOLS.md names every root command', () => {
  const tools = read('docs/TOOLS.md');
  assert.deepEqual(Object.keys(scripts).filter((name) => !new RegExp(`pnpm ${name}(?![\\w:-])`).test(tools)), []);
});
