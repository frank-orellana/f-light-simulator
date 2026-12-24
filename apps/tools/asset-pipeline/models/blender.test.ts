import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBlender, markerLine, parseBuildArgs } from './blender.ts';

const BASE = 'C:/Program Files/Blender Foundation';

test('findBlender: BLENDER wins, then the newest default Windows install, then the PATH', () => {
  const installed = (paths: string[]) => (p: string) => paths.includes(p);
  assert.equal(findBlender({ BLENDER: '/opt/blender/blender' }, installed([BASE])), '/opt/blender/blender');
  assert.equal(
    findBlender({}, installed([BASE, `${BASE}/Blender 4.2/blender.exe`, `${BASE}/Blender 5.1/blender.exe`])),
    `${BASE}/Blender 5.1/blender.exe`,
  );
  // The folder with no known version in it, or no folder at all: Blender on the PATH.
  assert.equal(findBlender({}, installed([BASE, `${BASE}/Blender 3.6/blender.exe`])), 'blender');
  assert.equal(findBlender({}, installed([])), 'blender');
});

test('parseBuildArgs: the models to build, and --files', () => {
  assert.deepEqual(parseBuildArgs([]), { ids: [], filesOnly: false });
  assert.deepEqual(parseBuildArgs(['cadet', '--files', 'whoop']), { ids: ['cadet', 'whoop'], filesOnly: true });
});

test('markerLine: the line a script prints when done, or none', () => {
  const log = 'Blender 5.1\nread spec\nMODEL cadet high 1234 tris\nsaved\n';
  assert.equal(markerLine(log, 'MODEL'), 'MODEL cadet high 1234 tris');
  assert.equal(markerLine(log, 'TREES'), undefined);
  // Only at a line's start.
  assert.equal(markerLine('no MODEL here\n', 'MODEL'), undefined);
});
