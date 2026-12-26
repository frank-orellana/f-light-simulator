import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openPlaces, placesDevPath } from '../placesProxy.ts';

test('the scenery is read by any device, by the dev app too, and never changed', () => {
  const { bypass } = openPlaces()['/places-dev'];
  assert.equal(bypass({ method: 'POST', headers: {} }), false);
  const from = (origin: string) => {
    const headers: Record<string, string> = { origin, 'sec-fetch-site': 'cross-site' };
    assert.equal(bypass({ method: 'GET', headers }), undefined);
    return headers;
  };
  assert.deepEqual(from('http://localhost'), {});
  // Geodata's guard sees where these come from, and refuses.
  for (const other of ['https://example.com', 'http://localhost.example.com', 'http://localhost:3000']) assert.equal(from(other).origin, other);
  assert.equal(placesDevPath('/places-dev/../api/sources'), '/places/');
});
