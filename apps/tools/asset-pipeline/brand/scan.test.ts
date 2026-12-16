import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AircraftSpec } from '../../../../packages/core/src/aircraft.ts';
import { brandProblems, glbJson, licenceProblems } from './scan.ts';

/** A binary glTF: its 12-byte header, then the JSON chunk (length, type) and a binary chunk. */
function glb(json: string) {
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '), 'utf8');
  const bin = Buffer.from([0x52, 0x32, 0x32, 0]); // bytes that spell "R22" stay unread
  const header = Buffer.alloc(12);
  header.write('glTF', 0, 'latin1');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8);
  const chunk = (data: Buffer, type: string) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, data]);
  };
  return Buffer.concat([header, chunk(text, 'JSON'), chunk(bin, 'BIN\0')]);
}

test('glbJson: the JSON chunk of a binary glTF, nothing from its binary chunk or other files', () => {
  const json = '{"nodes":[{"name":"rotor"}],"asset":{"version":"2.0"}}';
  assert.equal(glbJson(glb(json)).trim(), json);
  assert.equal(glbJson(Buffer.from('not a model at all, long enough')), '');
  assert.equal(glbJson(Buffer.from('glTF')), '');
});

test('brandProblems: each find with its file and line, or its file name', () => {
  assert.deepEqual(brandProblems('apps/web/src/a.ts', 'content', 'const a = 1;\n// a Robinson\nlet r22;'), [
    'apps/web/src/a.ts:2: "Robinson"',
    'apps/web/src/a.ts:3: "r22"',
  ]);
  assert.deepEqual(brandProblems('public/models/jetranger.glb', 'name', 'public/models/jetranger.glb'), [
    'public/models/jetranger.glb (file name): "jetranger"',
  ]);
  assert.deepEqual(brandProblems('apps/web/src/b.ts', 'content', 'align-items: center;'), []);
  // A real name inside a model's JSON is found; one in its binary data is not.
  assert.deepEqual(brandProblems('m.glb', 'content', glbJson(glb('{"nodes":[{"name":"Bell 206 body"}]}'))), [
    'm.glb:1: "Bell 206"',
  ]);
  assert.deepEqual(brandProblems('m.glb', 'content', glbJson(glb('{"nodes":[]}'))), []);
});

test('licenceProblems: a licensed aircraft needs its licence on file; generic ones need none', () => {
  const plane = (id: string, brand?: AircraftSpec['brand']) => ({ id, brand }) as AircraftSpec;
  const aircraft = [
    plane('generic'),
    plane('alsoGeneric', { status: 'generic' }),
    plane('onFile', { status: 'licensed', licenseRef: 'on-file.pdf' }),
    plane('missing', { status: 'licensed', licenseRef: 'gone.pdf' }),
    plane('noRef', { status: 'licensed' }),
  ];
  assert.deepEqual(licenceProblems(aircraft, (file) => file === 'on-file.pdf'), [
    'aircraft missing: licensed, but no licence in docs/licenses/ (gone.pdf)',
    'aircraft noRef: licensed, but no licence in docs/licenses/ (none given)',
  ]);
});
