// The text and the page for `pnpm lessons`: the lists and one lesson's steps in plain words, and one
// HTML file (no server) with the lessons in a side list and each step as a row, with its picture.
import type { LessonDefinition } from '../../packages/core/src/training.ts';
import { describeLesson, type LessonFacts, type StepFacts } from './describe.ts';
import { LABELS, type Head, type Lang } from './labels.ts';
import type { Picture } from './pictures.ts';

/** A step's fields in order, each with its heading. A fail is listed on its own line below. */
function fieldsOf(step: StepFacts): { head: Head; value: string }[] {
  const list: { head: Head; value: string }[] = [
    { head: 'big', value: step.big },
    { head: 'card', value: step.hint ? `${step.card} — ${step.hint}` : step.card },
    { head: 'world', value: step.world },
    { head: 'graded', value: step.graded },
    { head: 'where', value: step.where },
    { head: 'camera', value: step.camera },
    { head: 'parts', value: step.parts.join('; ') },
    { head: 'held', value: step.held },
    { head: 'autopilot', value: step.autopilot },
    { head: 'cue', value: step.cue },
    { head: 'pass', value: step.pass },
    ...step.fails.map((value) => ({ head: 'fails' as const, value })),
    { head: 'back', value: step.back },
    { head: 'after', value: step.after },
    { head: 'scene', value: step.scene },
    { head: 'points', value: step.points },
  ];
  return list.filter((f) => f.value !== '');
}

/** The lessons, grouped by track in the order the lessons list them. */
export function byTrack(lessons: readonly LessonDefinition[], lang: Lang): { track: string; lessons: LessonFacts[] }[] {
  const groups = new Map<string, LessonFacts[]>();
  for (const lesson of lessons) {
    const facts = describeLesson(lesson, lang);
    groups.set(facts.track, [...(groups.get(facts.track) ?? []), facts]);
  }
  return [...groups].map(([track, list]) => ({ track, lessons: list }));
}

const stepCount = (lesson: LessonDefinition) => lesson.steps.length;

/** `pnpm lessons`: each track, and its lessons with their number of steps. */
export function listText(lessons: readonly LessonDefinition[], lang: Lang): string {
  const L = LABELS[lang];
  if (lessons.length === 0) return L.noLessons;
  const width = Math.max(...lessons.map((l) => l.id.length));
  const out: string[] = [];
  for (const group of byTrack(lessons, lang)) {
    out.push(group.track);
    for (const facts of group.lessons) {
      const lesson = lessons.find((l) => l.id === facts.id)!;
      out.push(`  ${facts.id.padEnd(width)}  ${facts.title}  (${L.steps(stepCount(lesson))})`);
    }
    out.push('');
  }
  return out.join('\n').trimEnd();
}

/** One lesson's steps in order, in plain words. */
export function lessonText(lesson: LessonDefinition, lang: Lang): string {
  const L = LABELS[lang];
  const facts = describeLesson(lesson, lang);
  const out: string[] = [
    `${facts.title}  [${facts.id}]`,
    `${facts.track} · ${L.passMark(facts.passMark)} · ${facts.view}`,
    '',
  ];
  for (const step of facts.steps) {
    out.push(L.stepHead(step.n, step.id));
    for (const field of fieldsOf(step)) out.push(`    ${L.heads[field.head]}: ${field.value}`);
    out.push('');
  }
  if (facts.missing.length) out.push(L.missing(facts.missing.join(', ')));
  return out.join('\n').trimEnd();
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

const STYLE = `
body{margin:0;font:14px/1.45 system-ui,sans-serif;color:#1b1f24;display:grid;grid-template-columns:260px 1fr;min-height:100vh}
nav{position:sticky;top:0;height:100vh;overflow:auto;padding:14px;background:#f3f5f8;border-right:1px solid #d8dde4;box-sizing:border-box}
nav h3{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#57606a;margin:16px 0 4px}
nav ul{list-style:none;margin:0;padding:0} nav li{margin:3px 0} nav a{color:#0b5cad;text-decoration:none} nav small{color:#57606a}
main{padding:20px 28px;max-width:1200px}
section{margin-bottom:40px} section h2 small{font-weight:400;color:#57606a;font-size:13px}
.missing{color:#a40e26;font-weight:600}
.step{border-top:1px solid #d8dde4;padding:12px 0} .step h4{margin:0 0 8px;font-size:15px}
.row{display:grid;grid-template-columns:minmax(220px,380px) 1fr;gap:18px;align-items:start}
figure{margin:0} figure img{width:100%;border:1px solid #d8dde4;border-radius:4px;display:block}
figure figcaption{color:#57606a;font-size:12px;margin-top:4px} figure.none{color:#57606a;font-style:italic;padding:24px 0}
dl{display:grid;grid-template-columns:150px 1fr;gap:4px 12px;margin:0} dt{color:#57606a;font-weight:600} dd{margin:0}
@media (max-width:820px){body{grid-template-columns:1fr} nav{position:static;height:auto} .row{grid-template-columns:1fr}}
`;

/** The lessons page: a side list by track, and each lesson's steps as rows with their pictures. */
export function pageHtml(lessons: readonly LessonDefinition[], lang: Lang, pics: ReadonlyMap<string, Picture>): string {
  const L = LABELS[lang];
  const e = escapeHtml;
  const groups = byTrack(lessons, lang);
  const nav = groups.map((g) => `<h3>${e(g.track)}</h3><ul>${g.lessons.map((f) =>
    `<li><a href="#${e(f.id)}">${e(f.title)}</a> <small>${e(L.steps(stepCount(lessons.find((l) => l.id === f.id)!)))}</small></li>`).join('')}</ul>`).join('');
  const sections = groups.flatMap((g) => g.lessons).map((facts) => {
    const rows = facts.steps.map((step) => {
      const pic = pics.get(step.id);
      const picture = pic
        ? `<figure><img src="${e(pic.src)}" alt="${e(step.id)}" loading="lazy"><figcaption>${e(pic.caption)}</figcaption></figure>`
        : `<figure class="none">${e(L.noPicture)}</figure>`;
      const fields = fieldsOf(step).map((f) => `<dt>${e(L.heads[f.head])}</dt><dd>${e(f.value)}</dd>`).join('');
      return `<article class="step" id="${e(facts.id)}-${e(step.id)}"><h4>${e(L.stepHead(step.n, step.id))}</h4><div class="row">${picture}<dl>${fields}</dl></div></article>`;
    }).join('');
    const missing = facts.missing.length ? `<p class="missing">${e(L.missing(facts.missing.join(', ')))}</p>` : '';
    return `<section id="${e(facts.id)}"><h2>${e(facts.title)} <small>${e(facts.id)}</small></h2><p>${e(`${facts.track} · ${L.passMark(facts.passMark)} · ${facts.view}`)}</p>${missing}${rows}</section>`;
  }).join('');
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><title>${e(L.copy)}</title><style>${STYLE}</style></head>
<body><nav><strong>${e(L.copy)}</strong>${nav}</nav><main>${sections}</main></body></html>
`;
}
