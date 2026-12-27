// The release version script (scripts/bump-version.ts), which the desktop app's auto-update needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bumpVersion, nextVersion, VERSIONED } from '../../scripts/bump-version.ts';

test('the next version: a step, or one given that is higher', () => {
  assert.equal(nextVersion('0.2.0'), '0.2.1');
  assert.equal(nextVersion('0.2.9', 'minor'), '0.3.0');
  assert.equal(nextVersion('0.2.9', 'major'), '1.0.0');
  assert.equal(nextVersion('0.2.0', '0.10.0'), '0.10.0');
  assert.throws(() => nextVersion('0.2.0', '0.2.0'), /not higher/);
  assert.throws(() => nextVersion('0.2.0', '0.1.9'), /not higher/);
  assert.throws(() => nextVersion('0.2.0', 'next'), /not a version/);
  assert.throws(() => nextVersion('0.2.0', '0.2.01'), /not a version/);
  assert.throws(() => nextVersion('0.2.0-beta'), /not a version/);
});

test('every versioned package goes up together, and only its version line changes', () => {
  const root = mkdtempSync(join(tmpdir(), 'f-light-version-'));
  try {
    for (const path of VERSIONED) {
      mkdirSync(join(root, dirname(path)), { recursive: true });
      writeFileSync(join(root, path), `{\n  "name": "x",\n  "version": "0.2.0",\n  "private": true\n}\n`);
    }
    assert.equal(bumpVersion(pathToFileURL(root + '/').href, 'minor'), '0.3.0');
    for (const path of VERSIONED) assert.equal(readFileSync(join(root, path), 'utf8'), `{\n  "name": "x",\n  "version": "0.3.0",\n  "private": true\n}\n`);
    writeFileSync(join(root, VERSIONED[0]), '{ "version": "9.9.9" }');
    assert.throws(() => bumpVersion(pathToFileURL(root + '/').href), /disagree/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the repository\'s packages carry one version', () => {
  const root = new URL('../../', import.meta.url);
  const versions = VERSIONED.map((p) => (JSON.parse(readFileSync(new URL(p, root), 'utf8')) as { version: string }).version);
  assert.equal(new Set(versions).size, 1, versions.join(', '));
});
