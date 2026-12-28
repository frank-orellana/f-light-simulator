// Every lesson reads in English and in Spanish with no missing text: each step's words resolve from the
// game's locales, and the output holds no unresolved key or broken value. Run with the lessons' loader:
//   node --import ./scripts/lessons/register.mjs --test scripts/lessons.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LESSONS } from '../packages/core/src/lessons.ts';
import type { LessonDefinition, LessonStep, StepGoal } from '../packages/core/src/training.ts';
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

/** A one-step lesson with one goal, to read the goal's words alone. */
function oneGoal(goal: StepGoal): LessonDefinition {
  const step = { id: 's', promptKey: 'x', goal } as unknown as LessonStep;
  return { id: 'test', track: 'rcPlane', recommendedView: 'chase', steps: [step] } as unknown as LessonDefinition;
}

/** Control goals and what they must read: a maximum is "or less", a maximum of 0 is "off", a range reads both ends. */
const CONTROL_CASES: { name: string; goal: StepGoal; en: string; es: string }[] = [
  { name: 'a maximum above 0 reads "or less"', goal: { kind: 'control', control: 'flaps', max: 0.34 }, en: '34 % or less', es: '34 % o menos' },
  { name: 'a maximum of 0 reads "off"', goal: { kind: 'control', control: 'parkingBrake', max: 0 }, en: 'off', es: 'apagado' },
  { name: 'a minimum above 0 reads "or more" and its side', goal: { kind: 'control', control: 'throttle', min: 0.5, holdSeconds: 0.3 }, en: '50 % or more up, held 0.3 s', es: '50 % o más arriba, mantenido 0.3 s' },
  { name: 'a maximum below 0 reads "or more" to its side', goal: { kind: 'control', control: 'roll', max: -0.35 }, en: '35 % or more to the left', es: '35 % o más a la izquierda' },
  { name: 'a minimum below 0 reads "or less" to its side', goal: { kind: 'control', control: 'roll', min: -0.2 }, en: '20 % or less to the left', es: '20 % o menos a la izquierda' },
  { name: 'a minimum and a maximum read as a range', goal: { kind: 'control', control: 'throttle', min: 0.2, max: 0.6 }, en: 'between 20 % up and 60 % up', es: 'entre 20 % arriba y 60 % arriba' },
  { name: 'a range across the centre', goal: { kind: 'control', control: 'roll', min: -0.2, max: 0.6 }, en: 'between 20 % to the left and 60 % to the right', es: 'entre 20 % a la izquierda y 60 % a la derecha' },
  { name: 'a range from the centre', goal: { kind: 'control', control: 'roll', min: 0, max: 0.6 }, en: 'between centred and 60 % to the right', es: 'entre centrado y 60 % a la derecha' },
  { name: 'both ways: seconds in all, on each side', goal: { kind: 'control', control: 'roll', bothWays: 0.75, holdSeconds: 0.7 }, en: '75 % or more each way, 0.7 s in all on each side', es: '75 % o más en cada sentido, 0.7 s en total en cada lado' },
  { name: 'either way', goal: { kind: 'control', control: 'pitch', absMin: 0.35 }, en: '35 % or more either way', es: '35 % o más en cualquier sentido' },
];

for (const lang of LANGS) {
  for (const c of CONTROL_CASES) {
    test(`a control goal in ${lang}: ${c.name}`, () => {
      const pass = describeLesson(oneGoal(c.goal), lang).steps[0].pass;
      assert.ok(pass.includes(lang === 'en' ? c.en : c.es), `"${pass}" should say "${lang === 'en' ? c.en : c.es}"`);
    });
  }
}
