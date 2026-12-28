import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentSecurityPolicy, headersFile, HSTS_MAX_AGE, hostedHeaders, originsOf, readHeadersFile, UNUSED_FEATURES } from '../securityHeaders.ts';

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
  assert.deepEqual(headers.map(([name]) => name), [
    'Content-Security-Policy', 'X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy', 'Strict-Transport-Security', 'Permissions-Policy', 'Reporting-Endpoints',
  ]);
  // Only the game's own pages may frame it (the benchmark); the Android app's policy leaves it out.
  assert.match(Object.fromEntries(headers)['Content-Security-Policy']!, /; frame-ancestors 'self'$/);
  assert.equal(Object.fromEntries(headers)['X-Frame-Options'], 'SAMEORIGIN');
  assert.doesNotMatch(contentSecurityPolicy([], { inlineScripts: true }), /frame-ancestors/);
  assert.equal(Object.fromEntries(headers)['Strict-Transport-Security'], `max-age=${HSTS_MAX_AGE}`);
  assert.equal(Object.fromEntries(headers)['Permissions-Policy'], 'camera=(), display-capture=(), hid=(), midi=(), payment=(), serial=(), usb=()');
  assert.equal(Object.fromEntries(headers)['Reporting-Endpoints'], 'crash-reporting="https://api.example.com/v1/reports"');
  // Crash reports go only to an https API.
  assert.equal(hostedHeaders('/api', undefined).length, 6);
  const file = headersFile(headers);
  assert.match(file, /^\/\*\n {2}Content-Security-Policy: default-src 'self'; /);
  assert.deepEqual(readHeadersFile(file), headers);
});

test('the features the policy turns off are used nowhere in the game', () => {
  // What calls each: a feature the game takes up must come off UNUSED_FEATURES first.
  const calls: Record<(typeof UNUSED_FEATURES)[number], RegExp> = {
    camera: /getUserMedia|mediaDevices/, 'display-capture': /getDisplayMedia/, hid: /navigator\.hid\b/,
    midi: /requestMIDIAccess/, payment: /PaymentRequest/, serial: /navigator\.serial\b/, usb: /navigator\.usb\b/,
  };
  assert.deepEqual(Object.keys(calls).sort(), [...UNUSED_FEATURES].sort());
  const src = fileURLToPath(new URL('../src/', import.meta.url));
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|vue)$/.test(name) ? [path] : [];
  });
  for (const file of files(src)) {
    const text = readFileSync(file, 'utf8');
    for (const [feature, call] of Object.entries(calls)) assert.ok(!call.test(text), `${file} uses ${feature}`);
  }
});
