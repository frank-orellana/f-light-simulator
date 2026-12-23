import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AIRCRAFT } from '../../../../packages/core/src/aircraft.ts';
import { builderScript, findBlender, markerLine, parseBuildArgs, withTempDir } from './blender.ts';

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

test('parseBuildArgs: aircraft ids, and --previews with its folder', () => {
  assert.deepEqual(parseBuildArgs([]), { ids: [], previews: undefined, filesOnly: false });
  assert.deepEqual(parseBuildArgs(['cadet', 'whoop']), { ids: ['cadet', 'whoop'], previews: undefined, filesOnly: false });
  assert.deepEqual(parseBuildArgs(['cadet', '--previews', 'out/pics', 'tourer']), { ids: ['cadet', 'tourer'], previews: 'out/pics', filesOnly: false });
  assert.deepEqual(parseBuildArgs(['--previews', 'pics', '--files']), { ids: [], previews: 'pics', filesOnly: true });
});

test('builderScript: airplanes, ducted whoops and open-prop quads each get their own script, helicopters and model files none', () => {
  const byId = (id: string) => AIRCRAFT.find((a) => a.id === id)!.flight!;
  const without = (id: string) => { const f = byId(id); return { ...f, look: { ...f.look, model: undefined } }; };
  assert.equal(builderScript(without('tourer')), 'airplane');
  assert.equal(builderScript(without('whoop')), 'quad');
  assert.equal(builderScript(without('racer')), 'racer');
  assert.equal(builderScript(without('heliPiston')), undefined);
  for (const a of AIRCRAFT) if (a.flight) assert.equal(builderScript(a.flight), undefined, `${a.id}: from its model file`);
  // Every other aircraft the game has is built by a script that is here.
  for (const a of AIRCRAFT) {
    if (!a.flight || a.flight.model === 'heli' || a.flight.look.model?.startsWith('aircraft/')) continue;
    assert.ok(existsSync(join(import.meta.dirname, `${builderScript(a.flight)}.py`)), a.id);
  }
});

test('markerLine: the line a script prints when done, or none', () => {
  const log = 'Blender 5.1\nread spec\nMODEL cadet high 1234 tris\nsaved\n';
  assert.equal(markerLine(log, 'MODEL'), 'MODEL cadet high 1234 tris');
  assert.equal(markerLine(log, 'TREES'), undefined);
  // Only at a line's start.
  assert.equal(markerLine('no MODEL here\n', 'MODEL'), undefined);
});

test('withTempDir: the folder is there for the work, and gone after, even when it throws', () => {
  let seen = '';
  assert.equal(withTempDir('f-light-test-', (dir) => { seen = dir; assert.ok(existsSync(dir)); return 7; }), 7);
  assert.ok(seen && !existsSync(seen));
  assert.throws(() => withTempDir('f-light-test-', (dir) => {
    seen = dir;
    writeFileSync(join(dir, 'spec.json'), '{}');
    throw new Error('blender failed');
  }), /blender failed/);
  assert.ok(!existsSync(seen));
});
