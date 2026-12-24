import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTile } from '../src/render/isTile.ts';

test("A host's page in place of a missing file is not taken for a tile", () => {
  const answer = (type: string, status = 200) => new Response('x', { status, headers: { 'content-type': type } });
  assert.equal(isTile(answer('application/octet-stream')), true);
  assert.equal(isTile(answer('text/html; charset=utf-8')), false);
  assert.equal(isTile(answer('application/octet-stream', 404)), false);
});
