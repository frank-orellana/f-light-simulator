import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { MAPS } from '@f-light/core/maps';

// A built-in map is the fallback when its place can't load, so every file it names must ship.
test('every file a built-in map names is in public/', () => {
  for (const map of MAPS) {
    const files = [map.terrainFile, map.treeFile, map.buildingsFile, ...(map.imagery ?? []).map((i) => i.file)];
    for (const file of files.filter((f): f is string => !!f)) {
      assert.ok(existsSync(new URL(`../public/${file}`, import.meta.url)), `${map.id}: ${file}`);
    }
  }
});
