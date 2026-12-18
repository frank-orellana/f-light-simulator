// Keeps the HUD and OSD cheap to draw over the flying view (docs/PERFORMANCE.md, "What slowed the
// phones"). `backdrop-filter: blur` on five quick-menu buttons cost 8-17 ms a frame on phones:
// the browser copies and blurs the live picture under each, every frame. `scene.render()` timings
// and `pnpm bench` can't see it, only whole frames on a device do, so this scans the styles instead.
//   pnpm --filter @f-light/web test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('..', import.meta.url));

/**
 * mix-blend-mode that is known and accepted, by file and count. Each blends with whatever is under it,
 * the canvas included, every frame it changes. Add one only with a measurement on a phone.
 */
const BLENDS_ALLOWED: Record<string, number> = {
  // The radio screen's snow, over the onboard video: about 200 × 112 px, and only when the video
  // breaks up far from the pilot. Not measured on its own yet.
  'src/ui/osd/OsdRadioScreen.vue': 1,
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return files(path);
    return /\.(vue|css|ts|html)$/.test(e.name) ? [path] : [];
  });
}

/** The file without comments, so a note saying what not to use isn't taken for a use. */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/(^|\s)\/\/.*$/gm, '$1');
}

/** Every file the game's page is made of, by its path under apps/web, without comments. */
const sources = [...files(join(web, 'src')), join(web, 'index.html')].map((path) => ({
  file: relative(web, path).replaceAll('\\', '/'),
  text: code(readFileSync(path, 'utf8')),
}));

type Source = { file: string; text: string };

/** Where a CSS property (or its inline-style name in script) is set to anything but `free` values, which cost nothing. */
function uses(css: string, js: string, free: string[], list: Source[] = sources) {
  const set = new RegExp(`(?:^|[\\s;{"'\`])(?:-webkit-)?${css}\\s*:\\s*([^;}"'\`]*)|\\b${js}\\b\\s*[:=]\\s*([^,;}]*)`, 'g');
  return list.flatMap(({ file, text }) => [...text.matchAll(set)]
    .map((m) => ({ file, value: (m[1] ?? m[2] ?? '').trim().replace(/^['"`]|['"`]$/g, '') }))
    .filter(({ value }) => !free.includes(value)));
}

test('nothing blurs or filters the view behind it (backdrop-filter)', () => {
  const found = uses('backdrop-filter', 'backdropFilter', ['none']);
  assert.deepEqual(found, [], 'backdrop-filter redraws the live picture under it every frame: use a plain darker background (docs/PERFORMANCE.md)');
});

test('nothing blends with the view behind it (mix-blend-mode), but the few measured', () => {
  const counts: Record<string, number> = {};
  for (const { file } of uses('mix-blend-mode', 'mixBlendMode', ['normal'])) counts[file] = (counts[file] ?? 0) + 1;
  assert.deepEqual(counts, BLENDS_ALLOWED, 'mix-blend-mode takes in the canvas under it every frame; a new one needs a phone measurement (docs/PERFORMANCE.md), then a line in BLENDS_ALLOWED');
});

/** Rules on the canvas or the page around it (`:root`, html, body, #app) that filter or blend: they redo the whole picture. */
function overCanvas(list: Source[] = sources) {
  const AROUND = /^(?::root|html|body|#app|canvas)$/;
  const COSTLY = /(?:^|;)\s*(?:-webkit-)?(?:filter|backdrop-filter|mix-blend-mode)\s*:\s*(?!none\b|normal\b)/;
  return list.flatMap(({ file, text }) => {
    // A scoped style reaches only its own component's elements, never the canvas (App.vue's is unscoped).
    const css = file.endsWith('.css') ? [text]
      : [...text.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/g)].filter((m) => !/\bscoped\b/.test(m[1])).map((m) => m[2]);
    return css.flatMap((sheet) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors, body]) => selectors.split(',').some((s) => AROUND.test(s.trim())) && COSTLY.test(body))
      .map(([, selectors]) => `${file}: ${selectors.trim()}`));
  });
}

test('the canvas and the page around it have no filter', () => {
  assert.deepEqual(overCanvas(), []);
});

test('the scan finds what it looks for, and not in comments', () => {
  // So the tests above can't pass by matching nothing.
  assert.ok(sources.some(({ file }) => file === 'src/App.vue'), 'App.vue is scanned');
  assert.ok(sources.some(({ file }) => file.startsWith('src/ui/osd/')), 'the OSD is scanned');
  const fake = (file: string, text: string): Source[] => [{ file, text: code(text) }];
  const blur = fake('a.vue', `<template><b :style="{ backdropFilter: 'blur(2px)' }" /></template>
<style scoped>
/* backdrop-filter: blur(1px) was here */
.btn { color: red; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.ok { backdrop-filter: none; }
</style>`);
  assert.equal(uses('backdrop-filter', 'backdropFilter', ['none'], blur).length, 3);
  assert.equal(uses('mix-blend-mode', 'mixBlendMode', ['normal'], fake('b.ts', "el.style.mixBlendMode = 'screen'; // mix-blend-mode: x")).length, 1);
  assert.deepEqual(overCanvas(fake('App.vue', '<style>\nhtml, body { filter: blur(1px); }\n@media (x) { canvas { filter: saturate(2); } }\n</style>')),
    ['App.vue: html, body', 'App.vue: canvas']);
  assert.deepEqual(overCanvas(fake('C.vue', '<style scoped>canvas { filter: blur(1px); }</style>')), []);
});
