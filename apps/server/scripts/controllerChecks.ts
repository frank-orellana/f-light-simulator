// What is left to check of the controllers the owner has, on each browser and system, and what they
// found (docs/CONTROLLER_DB.md, "To check"). It only reads, from this computer's API (pnpm dev).
//   pnpm controllers checks                             each system's count, what was found wrong or corrected, answers
//   pnpm controllers checks --system firefox-windows    one system, input by input
//   pnpm controllers checks --json                      all of it, for a script
import { parseArgs } from 'node:util';
import { validateDb } from '@f-light/core/controllers/db';
import { CHECK_SYSTEMS, checkLines, hasController, questionStates, type CheckLine, type OwnerChecks, type ReadsAs } from '@f-light/core/controllers/checks';
import { withDevToken } from '../../../scripts/devAdminToken.ts';
import { help } from '../../../scripts/help.ts';

help(import.meta.url);
const { values: args } = parseArgs({ args: process.argv.slice(2).filter((a) => a !== '--'), options: { system: { type: 'string' }, json: { type: 'boolean' } } });

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
if (args.system && !CHECK_SYSTEMS.some((s) => s.id === args.system)) fail(`No system "${args.system}". There are: ${CHECK_SYSTEMS.map((s) => s.id).join(', ')}`);

const base = `http://127.0.0.1:${process.env.API_PORT ?? 8787}/v1/controllers`;
async function read(path: string): Promise<unknown> {
  const res = await fetch(base + path, { headers: withDevToken(), signal: AbortSignal.timeout(10_000) }).catch(() => fail(`No API answers at ${base}: run pnpm dev`));
  if (res.status === 404) fail(`The API at ${base} is from before the checks: restart it from an up-to-date copy.`);
  if (!res.ok) fail(`${base}${path}: HTTP ${res.status}`);
  return res.json();
}
const [data, checks] = await Promise.all([read(''), read('/checks')]);
const valid = validateDb(data);
if (!valid.ok) fail(`The database does not validate: ${valid.error}`);
const db = valid.value, own = checks as OwnerChecks;
const lines = checkLines(db, own).filter((l) => !args.system || l.system === args.system);
const questions = questionStates(db, own).filter((q) => !args.system || !q.question.system || q.question.system === args.system);
const notHad = db.models.filter((m) => !hasController(db, own, m.id)).map((m) => m.name);

const name = (l: CheckLine) => `${l.model.name}, ${l.layout.kind}${l.layout.via ? ` (${l.layout.via})` : ''}`;
const reads = (r: readonly ReadsAs[] | undefined) => (r?.length ? r.map((x) => `channel ${x.channel}${x.hat ? ` ${x.hat}` : ''}${x.sign === -1 ? ' inverted' : ''}`).join(' and ') : 'nothing');
/** How many of each reason: "3 never, 1 changed". */
const why = (l: CheckLine) => Object.entries(Object.groupBy(l.open, (i) => i.open!)).map(([reason, list]) => `${list.length} ${reason}`).join(', ');

if (args.json) {
  console.log(JSON.stringify({
    lines: lines.map((l) => ({ layout: l.layout.id, system: l.system, done: l.done, impossible: l.check?.impossible?.reason,
      open: l.open.map((i) => ({ input: i.input.id, why: i.open })), checked: l.check?.inputs ?? [] })),
    questions: questions.map((q) => ({ ...q.question, answer: q.answer })), notHad,
  }, null, 1));
} else {
  for (const s of CHECK_SYSTEMS) {
    const here = lines.filter((l) => l.system === s.id);
    if (!here.length) continue;
    console.log(`\n${s.id}: ${here.filter((l) => !l.done).length} to check, ${here.filter((l) => l.done).length} done`);
    for (const l of here) {
      console.log(l.check?.impossible ? `  not possible  ${name(l)}: ${l.check.impossible.reason}`
        : l.done ? `  done          ${name(l)}` : `  to check      ${name(l)}: ${l.inputs.length ? `${l.open.length} of ${l.inputs.length} (${why(l)})` : 'it has no inputs yet'}`);
      if (args.system) for (const i of l.open) console.log(`                  ${i.input.label}: ${i.open}`);
    }
  }
  const found = lines.flatMap((l) => (l.check?.inputs ?? []).flatMap((c) => {
    const label = l.inputs.find((i) => i.input.id === c.input)?.input.label ?? c.input;
    const what = c.result === 'wrong' ? `WRONG: the mapping says ${reads(c.mapped)}, it read ${reads(c.found)}` : c.was ? `corrected: it was ${reads(c.was)}, now ${reads(c.mapped)}`
      : c.result === 'unreported' ? 'not reported by the browser' : c.result === 'skipped' ? `can't be checked: ${c.note}` : null;
    return what ? [`  ${l.system}, ${name(l)}, ${label}: ${what} (${c.tested.browser}, ${c.tested.at})`] : [];
  }));
  if (found.length) console.log(`\nFound\n${found.join('\n')}`);
  if (questions.length) console.log('\nQuestions');
  for (const { question: q, model, answer: a } of questions) console.log(`  ${a ? `${a.answer.toUpperCase()}${a.note ? ` "${a.note}"` : ''} (${a.tested.at})` : 'open'}  ${q.id}, ${model.name}${q.system ? `, ${q.system}` : ''}: ${q.en}`);
  if (notHad.length) console.log(`\nNot asked for, as they are not marked "I have this one": ${notHad.join(', ')}`);
}
