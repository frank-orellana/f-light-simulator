// The text and the page for `pnpm lessons`: the lists, and one lesson grouped by its scenes, with each
// line only where it says something new: a card, a label, the held controls or the autopilot show when
// they change within the scene; fails and where they go back to are said once for a scene whose steps
// all share them. The page (one HTML file, no server) has the same lines, with the storyboard pictures.
import type { LessonDefinition } from '../../packages/core/src/training.ts';
import { describeLesson, type LessonFacts, type StepFacts } from './describe.ts';
import { LABELS, type Head, type Lang } from './labels.ts';
import type { Picture } from './pictures.ts';

interface Line { head: Head; text: string }
interface StepBlock { title: string; lines: Line[]; pictures: Picture[] }
export interface SceneBlock { head: string; lines: Line[]; steps: StepBlock[] }

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The steps of each scene (a scene starts at a step with newScene, and at the lesson's first step). */
function groupScenes(steps: StepFacts[]): StepFacts[][] {
  const groups: StepFacts[][] = [];
  for (const step of steps) {
    if (groups.length === 0 || step.newScene) groups.push([]);
    groups[groups.length - 1].push(step);
  }
  return groups;
}

/** The lesson's scenes, in order, with the lines to read in each. */
export function scenesOf(lesson: LessonDefinition, lang: Lang, pics: ReadonlyMap<string, Picture[]>): { facts: LessonFacts; scenes: SceneBlock[] } {
  const L = LABELS[lang];
  const facts = describeLesson(lesson, lang);
  const scenes = groupScenes(facts.steps).map((group, index): SceneBlock => {
    const sharedFails = group.every((s) => same(s.fails, group[0].fails) && s.back === group[0].back);
    const failLine = (s: StepFacts): Line => ({ head: 'fails', text: `${s.fails.join('; ')} · ${L.heads.back}: ${s.back}` });
    const lines: Line[] = sharedFails && group[0].fails.length ? [failLine(group[0])] : [];
    const steps = group.map((step, i): StepBlock => {
      const prev = i > 0 ? group[i - 1] : undefined;
      const changed = (value: string, before: string | undefined): string | null => {
        if (before === undefined) return value || null;
        if (value === before) return null;
        return value || L.none;
      };
      const out: Line[] = [];
      if (step.big) out.push({ head: 'message', text: step.big });
      const card = step.hint ? `${step.card} — ${step.hint}` : step.card;
      const cardLine = changed(card, prev && (prev.hint ? `${prev.card} — ${prev.hint}` : prev.card));
      if (cardLine) out.push({ head: 'card', text: cardLine });
      const labels = changed(step.labels, prev?.labels);
      if (labels) out.push({ head: 'labels', text: labels });
      const camera = changed(step.camera, prev ? prev.camera : facts.view);
      if (camera) out.push({ head: 'camera', text: camera });
      const held = changed(step.held, prev?.held);
      if (held) out.push({ head: 'held', text: held });
      const autopilot = changed(step.autopilot, prev?.autopilot);
      if (autopilot) out.push({ head: 'autopilot', text: autopilot });
      if (step.cue) out.push({ head: 'cue', text: step.cue });
      out.push({ head: 'pass', text: step.pass });
      if (step.after) out.push({ head: 'after', text: step.after });
      const transition = [step.fades && L.fades, step.teleports && L.teleports].filter(Boolean).join('; ');
      if (transition) out.push({ head: 'transition', text: transition });
      if (step.points) out.push({ head: 'points', text: step.points });
      if (step.fails.length && !sharedFails) out.push(failLine(step));
      const tags = [step.world, step.notGraded && L.notGraded, step.headsetOnly && L.headsetOnly].filter(Boolean);
      const shots = [...new Set((pics.get(`${lesson.id}/${step.id}`) ?? []).map((p) => p.board))];
      if (shots.length) out.push({ head: 'pictures', text: shots.join(', ') });
      return { title: `${L.stepHead(step.n, step.id)} · ${tags.join(' · ')}`, lines: out, pictures: pics.get(`${lesson.id}/${step.id}`) ?? [] };
    });
    const first = group[0].n;
    const last = group[group.length - 1].n;
    return { head: L.sceneHead(index + 1, first, last), lines, steps };
  });
  return { facts, scenes };
}

/** `pnpm lessons`: each track, and its lessons with their number of steps. */
export function listText(lessons: readonly LessonDefinition[], lang: Lang): string {
  const L = LABELS[lang];
  if (lessons.length === 0) return L.noLessons;
  const width = Math.max(...lessons.map((l) => l.id.length));
  const out: string[] = [];
  let track = '';
  for (const lesson of lessons) {
    const facts = describeLesson(lesson, lang);
    if (facts.track !== track) {
      if (track) out.push('');
      track = facts.track;
      out.push(track);
    }
    out.push(`  ${facts.id.padEnd(width)}  ${facts.title}  (${L.steps(lesson.steps.length)})`);
  }
  return out.join('\n');
}

/** One lesson, in plain words, grouped by its scenes. */
export function lessonText(lesson: LessonDefinition, lang: Lang, pics: ReadonlyMap<string, Picture[]> = new Map()): string {
  const L = LABELS[lang];
  const { facts, scenes } = scenesOf(lesson, lang, pics);
  const out: string[] = [
    `${facts.title}  [${facts.id}]`,
    `${facts.track} · ${L.passMark(facts.passMark)} · ${facts.view} · ${facts.cameraFixed ? L.cameraFixed : L.cameraFree}`,
  ];
  for (const scene of scenes) {
    out.push('', scene.head);
    for (const line of scene.lines) out.push(`  ${L.heads[line.head]}: ${line.text}`);
    for (const step of scene.steps) {
      out.push(`  ${step.title}`);
      for (const line of step.lines) if (line.head !== 'pictures') out.push(`      ${L.heads[line.head]}: ${line.text}`);
    }
  }
  if (facts.missing.length) out.push('', L.missing(facts.missing.join(', ')));
  return out.join('\n');
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

const STYLE = `
body{margin:0;font:14px/1.45 system-ui,sans-serif;color:#1b1f24;display:grid;grid-template-columns:260px 1fr;min-height:100vh}
nav{position:sticky;top:0;height:100vh;overflow:auto;padding:14px;background:#f3f5f8;border-right:1px solid #d8dde4;box-sizing:border-box}
nav h3{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#57606a;margin:16px 0 4px}
nav ul{list-style:none;margin:0;padding:0} nav li{margin:3px 0} nav a{color:#0b5cad;text-decoration:none} nav small{color:#57606a}
main{padding:20px 28px;max-width:1200px}
section{margin-bottom:40px} section h2 small{font-weight:400;color:#57606a;font-size:13px}
.scene{margin:18px 0 8px} .scene h3{margin:0 0 4px;font-size:15px} .scene p{margin:2px 0;color:#24292f}
.step{border-top:1px solid #d8dde4;padding:10px 0} .step h4{margin:0 0 6px;font-size:14px}
.row{display:grid;grid-template-columns:minmax(220px,360px) 1fr;gap:16px;align-items:start}
.row.bare{grid-template-columns:1fr}
figure{margin:0 0 8px} figure img{width:100%;border:1px solid #d8dde4;border-radius:4px;display:block}
figure figcaption{color:#57606a;font-size:12px;margin-top:3px}
dl{display:grid;grid-template-columns:140px 1fr;gap:3px 12px;margin:0} dt{color:#57606a;font-weight:600} dd{margin:0}
.missing{color:#a40e26;font-weight:600}
@media (max-width:820px){body{grid-template-columns:1fr} nav{position:static;height:auto} .row{grid-template-columns:1fr}}
`;

/** The lessons page: a side list by track, and each lesson grouped by its scenes, with pictures. */
export function pageHtml(lessons: readonly LessonDefinition[], lang: Lang, pics: ReadonlyMap<string, Picture[]>): string {
  const L = LABELS[lang];
  const e = escapeHtml;
  const sections: { track: string; lesson: LessonDefinition }[] = lessons.map((lesson) => ({ track: describeLesson(lesson, lang).track, lesson }));
  const tracks = [...new Set(sections.map((s) => s.track))];
  const nav = tracks.map((track) => `<h3>${e(track)}</h3><ul>${sections.filter((s) => s.track === track).map(({ lesson }) => {
    const facts = describeLesson(lesson, lang);
    return `<li><a href="#${e(facts.id)}">${e(facts.title)}</a> <small>${e(L.steps(lesson.steps.length))}</small></li>`;
  }).join('')}</ul>`).join('');
  const body = sections.map(({ lesson }) => {
    const { facts, scenes } = scenesOf(lesson, lang, pics);
    const scenesHtml = scenes.map((scene) => {
      const lines = scene.lines.map((l) => `<p><b>${e(L.heads[l.head])}:</b> ${e(l.text)}</p>`).join('');
      const steps = scene.steps.map((step) => {
        const fig = step.pictures.map((p) => `<figure><img src="${e(p.src)}" alt="${e(p.board)}" loading="lazy"><figcaption>${e(p.board)}: ${e(p.caption)}</figcaption></figure>`).join('');
        const dl = step.lines.map((l) => `<dt>${e(L.heads[l.head])}</dt><dd>${e(l.text)}</dd>`).join('');
        return `<article class="step" id="${e(facts.id)}-${e(step.title.split(' ')[0])}"><h4>${e(step.title)}</h4><div class="row${fig ? '' : ' bare'}">${fig}<dl>${dl}</dl></div></article>`;
      }).join('');
      return `<div class="scene"><h3>${e(scene.head)}</h3>${lines}</div>${steps}`;
    }).join('');
    const missing = facts.missing.length ? `<p class="missing">${e(L.missing(facts.missing.join(', ')))}</p>` : '';
    return `<section id="${e(facts.id)}"><h2>${e(facts.title)} <small>${e(facts.id)}</small></h2><p>${e(`${facts.track} · ${L.passMark(facts.passMark)} · ${facts.view} · ${facts.cameraFixed ? L.cameraFixed : L.cameraFree}`)}</p>${missing}${scenesHtml}</section>`;
  }).join('');
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><title>${e(L.copy)}</title><style>${STYLE}</style></head>
<body><nav><strong>${e(L.copy)}</strong>${nav}</nav><main>${body}</main></body></html>
`;
}
