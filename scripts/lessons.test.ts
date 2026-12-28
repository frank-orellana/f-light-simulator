// Every lesson reads in English and in Spanish with no missing text: each step's words resolve from the
// game's locales, and the output holds no unresolved key or broken value. Run with the lessons' loader:
//   node --import ./scripts/lessons/register.mjs --test scripts/lessons.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LESSONS } from '../packages/core/src/lessons.ts';
import { describeLesson } from './lessons/describe.ts';
import { LABELS, type Lang } from './lessons/labels.ts';
import { lessonText, listText, pageHtml } from './lessons/render.ts';

const LANGS: Lang[] = ['en', 'es'];
const BROKEN = /\[missing text|\[falta el texto|undefined|NaN|\[object/;

for (const lang of LANGS) {
  test(`every lesson reads in ${lang} with no missing text`, () => {
    for (const lesson of LESSONS) {
      const facts = describeLesson(lesson, lang);
      assert.deepEqual(facts.missing, [], `${lesson.id} (${lang}): no text for ${facts.missing.join(', ')}`);
      assert.equal(facts.steps.length, lesson.steps.length, `${lesson.id}: one entry per step`);
      for (const step of facts.steps) {
        assert.notEqual(step.card, '', `${lesson.id} ${step.id} (${lang}): a card prompt`);
        assert.notEqual(step.pass, '', `${lesson.id} ${step.id} (${lang}): words for the goal`);
      }
      const text = lessonText(lesson, lang);
      assert.doesNotMatch(text, BROKEN, `${lesson.id} (${lang}) text`);
    }
  });

  test(`the list and the page in ${lang} are complete`, () => {
    const list = listText(LESSONS, lang);
    assert.doesNotMatch(list, BROKEN);
    for (const lesson of LESSONS) assert.match(list, new RegExp(`${lesson.id}\\s`));
    const html = pageHtml(LESSONS, lang, new Map());
    assert.doesNotMatch(html, BROKEN);
    assert.ok(html.includes(LABELS[lang].copy));
  });
}

test('the lesson ids are unique', () => {
  const ids = LESSONS.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length);
});
