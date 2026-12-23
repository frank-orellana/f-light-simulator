import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentSecurityPolicy, headersFile, hostedHeaders, originsOf, readHeadersFile } from '../securityHeaders.ts';

test('remote origins come from absolute addresses only', () => {
  assert.deepEqual(originsOf(['https://api.example.com/v1/', 'places-dev', '', undefined, 'https://cdn.example.com:8443/places', 'ftp://x']),
    ['https://api.example.com', 'https://cdn.example.com:8443']);
});

test('the policy lets the game reach its API and places, and nothing else', () => {
  const policy = contentSecurityPolicy(['https://api.example.com', 'https://cdn.example.com/places']);
  const rules = new Map(policy.split('; ').map((rule) => [rule.split(' ')[0], rule]));
  assert.equal(rules.get('connect-src'), "connect-src 'self' blob: data: https://api.example.com https://cdn.example.com");
  assert.equal(rules.get('img-src'), "img-src 'self' data: blob: https://api.example.com https://cdn.example.com");
  assert.equal(rules.get('script-src'), "script-src 'self'");
  assert.equal(rules.get('object-src'), "object-src 'none'");
  // The Android app's bridge is an inline script.
  assert.match(contentSecurityPolicy([], { inlineScripts: true }), /script-src 'self' 'unsafe-inline'/);
  assert.match(contentSecurityPolicy([]), /connect-src 'self' blob: data:;/);
});

test('the hosted headers, as _headers and read back', () => {
  const headers = hostedHeaders('https://api.example.com/', undefined);
  assert.deepEqual(headers.map(([name]) => name), ['Content-Security-Policy', 'X-Content-Type-Options', 'Referrer-Policy', 'Reporting-Endpoints']);
  assert.equal(Object.fromEntries(headers)['Reporting-Endpoints'], 'crash-reporting="https://api.example.com/v1/reports"');
  // Crash reports go only to an https API.
  assert.equal(hostedHeaders('/api', undefined).length, 3);
  const file = headersFile(headers);
  assert.match(file, /^\/\*\n {2}Content-Security-Policy: default-src 'self'; /);
  assert.deepEqual(readHeadersFile(file), headers);
});
