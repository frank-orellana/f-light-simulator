import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchor, faults, type Repo } from './docs.ts';

const FILES: Record<string, string> = {
  'docs/OTHER.md': '# Other things\n\n## What it `does`, and why\n\n- **Measure the\n  tablet:** how.\n\n## Twice\n\n## Twice\n',
  'apps/web/src/render/field.ts': '', 'packages/core/src/rtin.ts': '', 'scripts/group.ts': '',
};
const repo = (doc: string): Repo => ({
  files: new Set([...Object.keys(FILES), 'docs/A.md']), read: (file) => (file === 'docs/A.md' ? doc : FILES[file]),
  scripts: new Map([['', ['check', 'places', 'desktop']], ['geodata', ['world-terrain']]]),
  groups: new Map([['places', { words: ['build', 'city-tiles'], alone: false }], ['desktop', { words: ['open'], alone: true }]]),
});
const found = (doc: string) => faults(['docs/A.md'], repo(doc)).map(({ line, what }) => `${line}: ${what}`);

test('what is there passes: links, headings, ends of paths, commands, and examples that are no files', () => {
  assert.deepEqual(found([
    '# A', '[x](OTHER.md) [x](OTHER.md#what-it-does-and-why) [x](#a) [x](OTHER.md#twice-1) [x](https://example.com/no.md) [x](../apps/web/src/render)',
    '`render/field.ts` `field.ts:12` `core/rtin.ts` `../scripts/group.ts` `made.json` `docs/<name>.md` `data/places/index.json` `*.ts`',
    '`pnpm check --full`, `pnpm places build KBOS`, `pnpm desktop --no-build`, `pnpm --filter geodata world-terrain KGHG`, `pnpm install`',
    'See OTHER.md, "Measure the tablet", and (OTHER.md, "What it does").', '```', 'pnpm check; pnpm -r test-nothing | cat', '[x](gone.md)', '```',
  ].join('\n')), ['7: no command pnpm test-nothing']);
});

test('what is not there is said, with its line', () => {
  assert.deepEqual(found([
    '[x](gone.md)', '[x](OTHER.md#gone)', '`render/gone.ts`', '`gone.ts`', '`pnpm gone`', '`pnpm places gone`', '`pnpm world-terrain`', '`pnpm --filter gone build`', '(OTHER.md, "Gone for\ngood")', 'gone.md, "Anything"',
  ].join('\n')), [
    '1: no file for the link gone.md', '2: no heading for the link OTHER.md#gone', '3: no file render/gone.ts', '4: no file gone.ts', '5: no command pnpm gone', '6: no command pnpm places gone',
    '7: no command pnpm world-terrain', '8: no package gone', '9: no "Gone for good" in OTHER.md', '11: no file gone.md',
  ]);
});

test('anchors are as GitHub makes them', () => {
  assert.equal(anchor('What it `does`, and why: 50% — más'), 'what-it-does-and-why-50--más');
});
