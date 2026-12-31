import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUG_LIMITS, BUG_PICTURES, bugFileType, bugId, isBugId, pictureByDefault, validateBugReport } from '../src/bugReport.ts';
import { LogRing } from '../src/logRing.ts';

const report = {
  v: 1, id: '1226-K7FQ2', kind: 'bug', at: 5, description: 'The wing is gone', appVersion: '0.2.0', stage: 'dev', runtime: 'web', browser: 'Firefox 146 Windows', info: { map: 'kbos' },
};

test('a bug report sends its picture by default; one made after a crash or fatal error does not', () => {
  assert.equal(pictureByDefault('bug'), true);
  assert.equal(pictureByDefault('crash'), false);
  assert.equal(pictureByDefault('fatal'), false);
});

test('a report number says the day, and is one whatever the random numbers are', () => {
  const id = bugId(new Date(2026, 2, 7), [0, 29, 30, 255, 8]);
  assert.match(id, /^0307-A9A/);
  for (let n = 0; n < 256; n++) assert.ok(isBugId(bugId(new Date(), [n, n, n, n, n])));
  for (const wrong of ['1226-k7fq2', '../../x', '1226-K7FQ', '', 5]) assert.equal(isBugId(wrong), false);
});

test('a report keeps the known fields, and says which one is wrong', () => {
  const ok = validateBugReport({ ...report, ip: '1.2.3.4' });
  assert.deepEqual(ok, { ok: true, value: report, contact: false });
  // "Contact me" is told beside the report, and whose account it is, never by the report.
  assert.deepEqual(validateBugReport({ ...report, contact: true, userId: 'someone' }), { ok: true, value: report, contact: true });
  for (const [change, error] of [
    [{ id: 'x' }, 'id'], [{ kind: 'x' }, 'kind'], [{ description: 'x'.repeat(BUG_LIMITS.description + 1) }, 'description'], [{ installId: 'me' }, 'installId'],
    [{ info: [] }, 'info'], [{ info: { x: 'x'.repeat(BUG_LIMITS.info) } }, 'info'], [{ v: 2 }, 'version'], [{ browser: 1 }, 'build'], [{ contact: 'someone' }, 'contact'],
  ] as const) assert.deepEqual(validateBugReport({ ...report, ...change }), { ok: false, error });
  assert.equal(bugFileType('log', 'text/plain;charset=utf-8'), 'text/plain');
  assert.equal(bugFileType('screenshot', 'image/svg+xml'), undefined);
  assert.deepEqual(BUG_PICTURES.map((name) => bugFileType(name, 'image/webp')), Array(5).fill('image/webp'));
  assert.deepEqual([bugFileType('added4', 'application/json'), bugFileType('added1', 'text/html')], ['application/json', undefined]);
});

test('the log keeps the last lines, and counts one that repeats', () => {
  const ring = new LogRing(100);
  for (let i = 0; i < 3; i++) ring.add(1500, 'warn', 'again');
  assert.equal(ring.text(), '    1.50 warn again\n         (2 more like it)');
  for (let i = 0; i < 50; i++) ring.add(2000, 'log', `line ${i}`);
  assert.ok(ring.text().length <= 100);
  assert.match(ring.text(), /line 49$/);
  assert.equal(ring.count, 53);
  ring.add(0, 'log', 'x'.repeat(9000));
  assert.match(ring.text(), /9000 characters\)$/); // one line longer than all: still kept
});
