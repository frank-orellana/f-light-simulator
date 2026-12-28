// `pnpm lessons`: the lessons in plain words, from their data (packages/core/src/lessons) and the
// game's own texts. It only reads: no lesson or engine is changed.
//   pnpm lessons                  the lessons by track: id, title, number of steps
//   pnpm lessons <id>             one lesson's steps in order, in plain words (e.g. rc-plane-controller)
//   pnpm lessons --all            every lesson, in full
//   pnpm lessons --lang es        the words in Spanish (English by default; with any of the above)
//   pnpm lessons --open           one HTML file, no server: the lessons in a side list, each step as a row
//                                 with its storyboard picture where a run has one; opened in the browser
//   pnpm lessons --help
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LESSONS } from '../packages/core/src/lessons.ts';
import type { LessonDefinition } from '../packages/core/src/training.ts';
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

/** Step ids that appear once across all lessons: only those can take a picture without a mix-up. */
function uniqueStepIds(lessons: readonly LessonDefinition[]): Set<string> {
  const count = new Map<string, number>();
  for (const lesson of lessons) for (const step of lesson.steps) count.set(step.id, (count.get(step.id) ?? 0) + 1);
  return new Set([...count].filter(([, n]) => n === 1).map(([step]) => step));
}

function openFile(file: string) {
  const [command, ...rest] = process.platform === 'win32' ? ['explorer.exe', file]
    : process.platform === 'darwin' ? ['open', file] : ['xdg-open', file];
  spawn(command, rest, { detached: true, stdio: 'ignore' }).unref();
}

if (args.includes('--open')) {
  const dir = storyboardDir();
  const pics = pictures(dir, uniqueStepIds(LESSONS));
  mkdirSync(dir, { recursive: true });
  const page = join(dir, `lessons-${lang}.html`);
  writeFileSync(page, pageHtml(LESSONS, lang, pics));
  console.log(`${page} (${pics.size} step pictures)`);
  openFile(page);
} else if (args.includes('--all')) {
  console.log(LESSONS.map((lesson) => lessonText(lesson, lang)).join('\n\n' + '='.repeat(60) + '\n\n'));
} else if (id) {
  const lesson = LESSONS.find((l) => l.id === id);
  if (!lesson) {
    console.error(`No lesson called ${id}. Run pnpm lessons for the list.`);
    process.exit(1);
  }
  console.log(lessonText(lesson, lang));
} else {
  console.log(listText(LESSONS, lang));
}
