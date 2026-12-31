// A page of the hosted site opened at http:// goes to https:// (secureAddress.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { secureAddress } from '../src/platform/secureAddress.ts';

const API = 'https://api-test.example.org';

test('the hosted site at http goes to https, with the rest of the address', () => {
  assert.equal(secureAddress('http://game-test.example.org/play/?map=ksfo#x', API), 'https://game-test.example.org/play/?map=ksfo#x');
});

test('a page at https, on this machine or network, in an app or with a local API stays', () => {
  for (const page of ['https://game-test.example.org/play/', 'http://localhost:5173/', 'http://127.0.0.1:4173/', 'http://192.168.1.20:5173/', 'https://localhost/', 'flight://game/', 'http://other.org/']) {
    assert.equal(secureAddress(page, API), undefined, page);
  }
  for (const api of [undefined, '/api', 'http://localhost:8787', 'https://192.168.1.20:8787']) assert.equal(secureAddress('http://game-test.example.org/', api), undefined);
  assert.equal(secureAddress('http://192.168.1.30/', 'https://192.168.1.20:8787'), undefined);
});
