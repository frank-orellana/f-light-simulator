import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cacheKey, dirnameUrl, resolveUrlPath } from '../src/platform/urlPath.ts';

test('resolveUrlPath handles relative bases', () => {
  assert.equal(resolveUrlPath('places-dev', 'index.json'), 'places-dev/index.json');
  assert.equal(resolveUrlPath('places', '../maps/marshfield/place.json'), 'maps/marshfield/place.json');
  assert.equal(resolveUrlPath('', 'index.json'), 'index.json');
  assert.equal(resolveUrlPath('', '../a'), '../a');
});

test('resolveUrlPath preserves HTTP and HTTPS origins', () => {
  assert.equal(resolveUrlPath('https://cdn.example.com/places', 'index.json'), 'https://cdn.example.com/places/index.json');
  assert.equal(resolveUrlPath('https://cdn.example.com/places/', 'index.json?drafts'), 'https://cdn.example.com/places/index.json?drafts');
  assert.equal(resolveUrlPath('https://cdn.example.com/places/kghg', '../tiles/14/1/2.bin'), 'https://cdn.example.com/places/tiles/14/1/2.bin');
  assert.equal(resolveUrlPath('https://cdn.example.com', '../../escape'), 'https://cdn.example.com/escape');
  assert.equal(resolveUrlPath('http://127.0.0.1:8790/places', 'airports'), 'http://127.0.0.1:8790/places/airports');
});

test('resolveUrlPath preserves root-relative leading slash', () => {
  assert.equal(resolveUrlPath('/places-dev', 'index.json'), '/places-dev/index.json');
  assert.equal(resolveUrlPath('/', 'index.json'), '/index.json');
  assert.equal(resolveUrlPath('/places-dev/kghg', '../tiles/1.bin'), '/places-dev/tiles/1.bin');
});

test('resolveUrlPath passes absolute and root-relative targets through', () => {
  assert.equal(resolveUrlPath('places', 'https://other.example/x'), 'https://other.example/x');
  assert.equal(resolveUrlPath('https://cdn.example.com/places', '/abs'), '/abs');
});

test('dirnameUrl strips the trailing filename', () => {
  assert.equal(dirnameUrl('places/kghg/place.json'), 'places/kghg');
  assert.equal(dirnameUrl('https://cdn.example.com/places/index.json'), 'https://cdn.example.com/places');
  assert.equal(dirnameUrl('index.json'), '');
});

test('the browser\'s cache takes the desktop app\'s files too, under an http name', () => {
  assert.equal(cacheKey('/places-dev/kbos/map.json?v=2', 'flight://game/'), 'https://game/places-dev/kbos/map.json?v=2');
  assert.equal(cacheKey('content/a.json', 'flight://game/'), 'https://game/content/a.json');
  assert.equal(cacheKey('https://maps.example/a', 'flight://game/'), 'https://maps.example/a');
  assert.equal(cacheKey('/places-dev/a', 'http://localhost:5173/'), '/places-dev/a');
  assert.equal(cacheKey('/places-dev/a', undefined), '/places-dev/a');
});
