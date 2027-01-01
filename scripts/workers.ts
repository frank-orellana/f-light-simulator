// What the orchestrator's workers do now, read from their logs on this computer: it asks no agent, so it costs no tokens
// and disturbs nobody (docs/ORCHESTRATOR.md).
//   pnpm workers            the last 12 hours
//   pnpm workers --watch    again every 5 seconds, until stopped
//   pnpm workers --hours 48
//   pnpm workers --usage    what each conversation cost, the orchestrator's and older sessions' too: steps, summaries, context size
// Both show the copies of the repo (and worktrees) each worker works or worked in, the most used first.
//   pnpm workers --cost [--since T] [--until T]   what all conversations cost by kind of work, and the expired caches (cost.ts);
//                           without --since the last --hours. T: 2027-01-01T10:00:00Z, "2027-01-01 05:00" or 05:00 (this computer's time)
//     --save NAME           keeps the report in ~/.f-light/cost/NAME.json
//     --compare NAME        this period against a saved one, first in figures that do not grow with the amount of work
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { compare, COST, linesOf, measure, parse, show, stepsOf, timeOf, weighted, type Block, type Line, type Report, type Step } from './cost.ts';
import { help } from './help.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    watch: { type: 'boolean' }, usage: { type: 'boolean' }, hours: { type: 'string', default: '12' },
    cost: { type: 'boolean' }, since: { type: 'string' }, until: { type: 'string' }, save: { type: 'string' }, compare: { type: 'string' },
  },
});
const PROJECTS = join(homedir(), '.claude', 'projects');
/** No word for this long, in minutes: stuck, stopped with its session, or in one long command. */
const QUIET_MIN = 15;
const EVERY_MS = 5000;

interface Meta { description?: string; model?: string; finished?: boolean }

/** A copy of the repo or a worktree in a path; not the data folders that stand beside the worktrees. */
const COPY = /(?:flight-simulator|\.\.)[\\/]+(cadet-env-\w+|bench-old-trees|bridge-review|f-light-wt[\\/]+(?!data|places)[\w-]+)/g;
/** Where a command goes: `cd X`, `git -C X`, `W=X`. A path it only reads says little about where the work is. */
const GOES = /(?:\bcd|-C|\w=)\s*["']?([^\s"';]+)/g;
/** Less than this part of its steps in a copy was a visit. */
const VISIT = 0.1;

/** The copies a worker went to, the most used first. Its log always gives the orchestrator's folder as its own, so its commands tell. */
function copiesOf(steps: Block[]): string[] {
  const times = new Map<string, number>();
  for (const { input } of steps) {
    const command = String(input?.command ?? '');
    const paths = [...command.matchAll(GOES)].map((m) => m[1]).concat(String(input?.file_path ?? '')).join(' ');
    const names = new Set([...paths.matchAll(COPY)].map((m) => m[1].replace(/[\\/]+/, '/').replace('cadet-env-offload', 'pavilion')));
    if (/\bssh\s+pavilion/.test(command)) names.add('pavilion');
    for (const name of names) times.set(name, (times.get(name) ?? 0) + 1);
  }
  const all = [...times.values()].reduce((sum, n) => sum + n, 0);
  return [...times].filter(([, n]) => n >= all * VISIT).sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

const minutes = (ms: number) => Math.round(ms / 60_000);
const ago = (ms: number) => (minutes(ms) < 60 ? `${minutes(ms)} min` : `${(ms / 3_600_000).toFixed(1)} h`);
const short = (text: string, most = 110) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > most ? `${line.slice(0, most - 1)}…` : line; };

function said(step: Block | undefined): string {
  if (!step) return '';
  if (step.type === 'text') return `says: ${short(step.text ?? '')}`;
  if (step.type !== 'tool_use') return 'thinking';
  const { description, file_path: file, command, pattern } = step.input ?? {};
  return short(`${step.name}: ${String(description ?? (file && basename(String(file))) ?? command ?? pattern ?? '')}`);
}

function worker(log: string, now: number) {
  const meta = parse<Meta>(readFileSync(log.replace(/\.jsonl$/, '.meta.json'), 'utf8')) ?? {};
  const lines = [...linesOf(log)].map((l) => parse<Line>(l)).filter((l) => l !== null);
  const own = lines.filter((l) => l.type === 'assistant' && l.message);
  const copies = copiesOf(own.flatMap((l) => l.message!.content ?? []));
  const times = lines.flatMap((l) => (l.timestamp ? [Date.parse(l.timestamp)] : []));
  const from = Math.min(...times), to = Math.max(...times);
  // One answer is several lines with the same id, each with the same usage.
  const usage = new Map(own.map((l) => [l.message!.id, l.message!.usage]));
  const context = Math.max(0, ...[...usage.values()].map((u) => (u?.cache_read_input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0)));
  const last = own.at(-1);
  const state = meta.finished ? 'done' : minutes(now - to) >= QUIET_MIN ? 'quiet' : 'works';
  return {
    state, to,
    text: `${{ done: '✓ done ', quiet: '? quiet', works: '● works' }[state]}  ${meta.description ?? basename(log)}\n`
      + `           ${last?.message?.model ?? meta.model ?? '?'}${last?.effort ? ` ${last.effort}` : ''} · ${usage.size} steps in ${ago(to - from)} · `
      + `conversation ${Math.round(context / 1000)}k tokens · last word ${ago(now - to)} ago\n`
      + `           ${state === 'done' ? 'worked' : 'works'} in: ${copies.join(', ') || '?'}\n`
      + (state === 'done' ? '' : `           ${said(last?.message?.content?.at(-1))}\n`),
  };
}

/** Shorter conversations say nothing about the cost of a step. */
const FEWEST_STEPS = 15;

function usage(): string {
  const since = Date.now() - Number(args.hours) * 3_600_000, k = (n: number) => Math.round(n / 1000);
  const logs = readdirSync(PROJECTS).filter((p) => p.includes('flight-simulator'))
    .flatMap((p) => readdirSync(join(PROJECTS, p), { recursive: true }).map((f) => join(PROJECTS, p, String(f))))
    .filter((f) => f.endsWith('.jsonl') && statSync(f).mtimeMs > since);
  const rows = logs.flatMap((log) => {
    // Only the lines it counts are parsed and kept: a session's log is mostly tool results and pictures.
    const own: Line[] = [];
    let summaries = 0;
    for (const text of linesOf(log)) {
      if (!text.includes('"type":"assistant"') && !text.includes('"compact_boundary"')) continue;
      const line = parse<Line>(text);
      if (line?.subtype === 'compact_boundary') summaries += 1;
      else if (line?.type === 'assistant' && line.message?.usage && line.message.model?.startsWith('claude')) own.push(line);
    }
    const steps = [...new Map(own.map((l) => [l.message!.id, l.message!.usage!])).values()]
      .map((u) => ({ input: u.input_tokens ?? 0, write: u.cache_creation_input_tokens ?? 0, read: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 }));
    if (steps.length < FEWEST_STEPS) return [];
    const sizes = steps.map((s) => s.input + s.write + s.read).sort((a, b) => a - b);
    const cost = steps.reduce((sum, s) => sum + weighted({ input_tokens: s.input, cache_creation_input_tokens: s.write, cache_read_input_tokens: s.read, output_tokens: s.output }), 0);
    const written = steps.reduce((sum, s) => sum + s.write * COST.write, 0);
    const start = own[0].timestamp ?? '';
    return [{ start, row: {
      start: start.slice(5, 16), who: log.includes('subagents') ? 'worker' : 'session', id: basename(log).slice(0, 14), model: own.at(-1)!.message!.model!.replace('claude-', ''),
      steps: steps.length, summaries,
      'context k (median)': k(sizes[sizes.length >> 1]), 'context k (most)': k(sizes.at(-1)!),
      'cost k': k(cost), 'cost k a step': Number((cost / steps.length / 1000).toFixed(1)), 'cache writes %': Math.round(100 * written / cost),
      copies: (log.includes('subagents') ? copiesOf(own.flatMap((l) => l.message!.content ?? [])) : [relative(PROJECTS, log).split(sep)[0].replace(/^.*flight-simulator-(?=.)/, '')]).join(', '),
    } }];
  }).sort((a, b) => a.start.localeCompare(b.start));
  console.table(rows.map((r) => r.row));
  return 'Cost in thousands of input tokens: written to the cache 2, read from it 0.1, an answer 5. Not the price of the model.';
}

/** Commits of the period on main, merges not counted; null where git cannot tell. */
function commitsOnMain(since: number, until: number): number | null {
  const git = (...a: string[]) => execFileSync('git', a, { cwd: import.meta.dirname, encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] });
  try { git('fetch', '-q', 'origin', 'main'); } catch { /* without a network: as last fetched */ }
  try {
    return Number(git('rev-list', '--count', '--no-merges', `--since=${new Date(since).toISOString()}`, `--until=${new Date(until).toISOString()}`, 'origin/main'));
  } catch { return null; }
}

const REPORTS = join(homedir(), '.f-light', 'cost');
const reportFile = (name: string) => {
  if (!/^[\w.-]+$/.test(name)) throw new Error(`A report's name is letters, digits, dots and dashes, not "${name}".`);
  return join(REPORTS, `${name}.json`);
};

function cost(): string {
  const until = args.until ? timeOf(args.until) : Date.now();
  const since = args.since ? timeOf(args.since) : until - Number(args.hours) * 3_600_000;
  // Read first: a mistyped name should not cost the reading of every log.
  const before = args.compare ? JSON.parse(readFileSync(reportFile(args.compare), 'utf8')) as Report : undefined;
  const saved = args.save ? reportFile(args.save) : undefined;
  const seen = new Set<string>(), steps: Step[] = [];
  for (const project of readdirSync(PROJECTS).filter((p) => p.includes('flight-simulator'))) {
    for (const name of readdirSync(join(PROJECTS, project), { recursive: true }).map(String).sort()) {
      const log = join(PROJECTS, project, name);
      if (!name.endsWith('.jsonl') || statSync(log).mtimeMs < since) continue;
      steps.push(...stepsOf(linesOf(log), name.includes('subagents') ? 'worker' : 'session', log, seen));
    }
  }
  const report = measure(steps, since, until, commitsOnMain(since, until));
  if (saved) {
    mkdirSync(REPORTS, { recursive: true });
    writeFileSync(saved, `${JSON.stringify(report, null, 2)}\n`);
  }
  return [before ? compare(before, report, args.compare!) : show(report), ...(saved ? [`Saved: ${saved}`] : [])].join('\n');
}

function look(): string {
  const now = Date.now(), since = now - Number(args.hours) * 3_600_000;
  const logs = readdirSync(PROJECTS).filter((p) => p.includes('flight-simulator')).flatMap((project) => readdirSync(join(PROJECTS, project), { withFileTypes: true })
    .filter((d) => d.isDirectory()).map((d) => join(PROJECTS, project, d.name, 'subagents')).filter((d) => existsSync(d))
    .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.jsonl') && existsSync(join(d, f.replace(/\.jsonl$/, '.meta.json')))).map((f) => join(d, f))))
    .filter((f) => statSync(f).mtimeMs > since);
  const order = { works: 0, quiet: 1, done: 2 };
  const list = logs.map((f) => worker(f, now)).sort((a, b) => order[a.state as keyof typeof order] - order[b.state as keyof typeof order] || b.to - a.to);
  return list.length ? list.map((w) => w.text).join('\n') : `No workers in the last ${args.hours} hours.`;
}

if (args.cost) console.log(cost());
else if (args.usage) console.log(usage());
else if (!args.watch) console.log(look());
else for (;;) {
  console.clear();
  console.log(`${new Date().toLocaleTimeString()}\n\n${look()}`);
  await new Promise((resolve) => { setTimeout(resolve, EVERY_MS); });
}
