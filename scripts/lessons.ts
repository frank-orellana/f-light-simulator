// `pnpm lessons`: the lessons in plain words, from their data (packages/core/src/lessons) and the
// game's own texts. It only reads: no lesson or engine is changed.
//   pnpm lessons                  the lessons by track: id, title, number of steps
//   pnpm lessons <id>             one lesson's steps, grouped by scene (e.g. rc-plane-controller)
//   pnpm lessons --all            every lesson, in full
//   pnpm lessons --lang es        the words in Spanish (English by default; with any of the above)
//   pnpm lessons --open           one HTML file, no server: the lessons in a side list, each step with its
//                                 storyboard pictures where a run has them (flat and VR); opened in the browser
//   pnpm lessons --help
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LESSONS } from '../packages/core/src/lessons.ts';
import { help } from './help.ts';
import type { Lang } from './lessons/labels.ts';
import { lessonText, listText, pageHtml } from './lessons/render.ts';
import { pictures, storyboardDir } from './lessons/pictures.ts';

help(import.meta.url);

const args = process.argv.slice(2);
const langAt = args.indexOf('--lang');
const langName = langAt === -1 ? 'en' : args[langAt + 1];
if (langName !== 'en' && langName !== 'es') {
  console.error(`--lang takes en or es, not ${langName ?? 'nothing'}`);
  process.exit(1);
}
const lang: Lang = langName;
const id = args.find((a, i) => !a.startsWith('--') && (langAt === -1 || i !== langAt + 1));
const dir = storyboardDir();
const pics = pictures(dir);

function openFile(file: string) {
  const [command, ...rest] = process.platform === 'win32' ? ['explorer.exe', file]
    : process.platform === 'darwin' ? ['open', file] : ['xdg-open', file];
  spawn(command, rest, { detached: true, stdio: 'ignore' }).unref();
}

if (args.includes('--open')) {
  mkdirSync(dir, { recursive: true });
  const page = join(dir, `lessons-${lang}.html`);
  writeFileSync(page, pageHtml(LESSONS, lang, pics));
  console.log(`${page} (pictures for ${pics.size} steps)`);
  openFile(page);
} else if (args.includes('--all')) {
  console.log(LESSONS.map((lesson) => lessonText(lesson, lang, pics)).join('\n\n' + '='.repeat(60) + '\n\n'));
} else if (id) {
  const lesson = LESSONS.find((l) => l.id === id);
  if (!lesson) {
    console.error(`No lesson called ${id}. Run pnpm lessons for the list.`);
    process.exit(1);
  }
  console.log(lessonText(lesson, lang, pics));
} else {
  console.log(listText(LESSONS, lang));
}
