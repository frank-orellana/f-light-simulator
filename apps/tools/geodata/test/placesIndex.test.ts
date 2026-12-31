// places/index.json, written anew from the places in a folder.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { PlaceIndex } from '../src/place/manifest.ts';
import { writePlacesIndex } from '../src/place/placesIndex.ts';

test('a place built anew keeps the picture its index names, and one without gets none', () => {
  const dir = mkdtempSync(join(tmpdir(), 'places-index-')), file = join(dir, 'index.json');
  const place = (slug: string, version: number) => {
    mkdirSync(join(dir, slug), { recursive: true });
    writeFileSync(join(dir, slug, 'place.json'), JSON.stringify({ id: slug, slug, name: slug, kind: 'airport', version, origin: { lat: 0, lon: 0 }, files: [], release: { shippable: true }, bundleIn: [] }));
  };
  const read = () => JSON.parse(readFileSync(file, 'utf8')) as PlaceIndex;
  try {
    place('kbos', 1);
    place('kowd', 1);
    writePlacesIndex(dir);
    const first = read();
    first.places[0].preview = 'previews/kbos-31b09bd5.webp';
    writeFileSync(file, JSON.stringify(first));
    place('kbos', 2);
    writePlacesIndex(dir);
    assert.deepEqual(read().places.map((p) => [p.slug, p.version, p.preview]), [['kbos', 2, 'previews/kbos-31b09bd5.webp'], ['kowd', 1, undefined]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
