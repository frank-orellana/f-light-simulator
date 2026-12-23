// The races on real places, checked with the terrain and trees the game ships for them: a place
// built again can put a tree where a course goes. (Core's own test has the maps without them.)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findMap } from '@f-light/core/maps';
import { checkTrack } from '@f-light/core/race/check';
import { TRACKS } from '@f-light/core/race/tracks';
import { decodeTerrain } from '@f-light/core/terrain';
import { decodeTrees } from '@f-light/core/treeFile';

const file = (map: string, name: string) => new URL(`../public/places/${map}/${name}`, import.meta.url);
const read = (url: URL) => new Uint8Array(readFileSync(url)).buffer;
const onPlaces = TRACKS.filter((track) => existsSync(file(track.map, 'trees.bin')));

test('races on real places keep clear of their trees and ground', () => {
  assert.ok(onPlaces.length > 0);
  for (const track of onPlaces) {
    const map = { ...findMap(track.map), terrain: decodeTerrain(read(file(track.map, 'terrain.bin'))), trees: decodeTrees(read(file(track.map, 'trees.bin'))) };
    const errors = checkTrack(track, map).problems.filter((p) => p.level === 'error');
    assert.deepEqual(errors, [], track.id);
  }
});
