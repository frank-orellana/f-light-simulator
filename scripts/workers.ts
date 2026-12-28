// What the orchestrator's workers do now, read from their logs on this computer: it asks no agent, so it costs no tokens
// and disturbs nobody (docs/ORCHESTRATOR.md).
//   pnpm workers            the last 12 hours
//   pnpm workers --watch    again every 5 seconds, until stopped
//   pnpm workers --hours 48
//   pnpm workers --usage    what each conversation cost, the orchestrator's and older sessions' too: steps, summaries, context size
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { help } from './help.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { watch: { type: 'boolean' }, usage: { type: 'boolean' }, hours: { type: 'string', default: '12' } },
});
const PROJECTS = join(homedir(), '.claude', 'projects');
/** No word for this long, in minutes: stuck, stopped with its session, or in one long command. */
const QUIET_MIN = 15;
const EVERY_MS = 5000;

interface Step { type: string; name?: string; text?: string; input?: Record<string, unknown> }
interface Line {
  type: string; subtype?: string; timestamp?: string; effort?: string;
  message?: { id?: string; model?: string; content?: Step[]; usage?: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; output_tokens?: number } };
}
interface Meta { description?: string; model?: string; finished?: boolean }

const parse = <T>(text: string): T | null => { try { return JSON.parse(text) as T; } catch { return null; } }; // its last line may be half written
const minutes = (ms: number) => Math.round(ms / 60_000);
const ago = (ms: number) => (minutes(ms) < 60 ? `${minutes(ms)} min` : `${(ms / 3_600_000).toFixed(1)} h`);
const short = (text: string, most = 110) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > most ? `${line.slice(0, most - 1)}…` : line; };

function said(step: Step | undefined): string {
  if (!step) return '';
  if (step.type === 'text') return `says: ${short(step.text ?? '')}`;
  if (step.type !== 'tool_use') return 'thinking';
  const { description, file_path: file, command, pattern } = step.input ?? {};
  return short(`${step.name}: ${String(description ?? (file && basename(String(file))) ?? command ?? pattern ?? '')}`);
}

function worker(log: string, now: number) {
  const meta = parse<Meta>(readFileSync(log.replace(/\.jsonl$/, '.meta.json'), 'utf8')) ?? {};
  const lines = readFileSync(log, 'utf8').split('\n').map((l) => parse<Line>(l)).filter((l) => l !== null);
  const own = lines.filter((l) => l.type === 'assistant' && l.message);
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
      + (state === 'done' ? '' : `           ${said(last?.message?.content?.at(-1))}\n`),
  };
}

/** Prices in units of one input token: written to the cache for an hour 2, read from it 0.1, an answer 5. The same for every model,
 *  so a row compares ways of working, not models. */
const COST = { write: 2, read: 0.1, output: 5 };
/** Shorter conversations say nothing about the cost of a step. */
const FEWEST_STEPS = 15;

function usage(): string {
  const since = Date.now() - Number(args.hours) * 3_600_000, k = (n: number) => Math.round(n / 1000);
  const logs = readdirSync(PROJECTS).filter((p) => p.includes('flight-simulator'))
    .flatMap((p) => readdirSync(join(PROJECTS, p), { recursive: true }).map((f) => join(PROJECTS, p, String(f))))
    .filter((f) => f.endsWith('.jsonl') && statSync(f).mtimeMs > since);
  const rows = logs.flatMap((log) => {
    const lines = readFileSync(log, 'utf8').split('\n').map((l) => parse<Line>(l)).filter((l) => l !== null);
    const own = lines.filter((l) => l.type === 'assistant' && l.message?.usage && l.message.model?.startsWith('claude'));
    const steps = [...new Map(own.map((l) => [l.message!.id, l.message!.usage!])).values()]
      .map((u) => ({ input: u.input_tokens ?? 0, write: u.cache_creation_input_tokens ?? 0, read: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 }));
    if (steps.length < FEWEST_STEPS) return [];
    const sizes = steps.map((s) => s.input + s.write + s.read).sort((a, b) => a - b);
    const cost = steps.reduce((sum, s) => sum + s.input + s.write * COST.write + s.read * COST.read + s.output * COST.output, 0);
    const written = steps.reduce((sum, s) => sum + s.write * COST.write, 0);
    const start = own[0].timestamp ?? '';
    return [{ start, row: {
      start: start.slice(5, 16), who: log.includes('subagents') ? 'worker' : 'session', id: basename(log).slice(0, 14), model: own.at(-1)!.message!.model!.replace('claude-', ''),
      steps: steps.length, summaries: lines.filter((l) => l.subtype === 'compact_boundary').length,
      'context k (median)': k(sizes[sizes.length >> 1]), 'context k (most)': k(sizes.at(-1)!),
      'cost k': k(cost), 'cost k a step': Number((cost / steps.length / 1000).toFixed(1)), 'cache writes %': Math.round(100 * written / cost),
    } }];
  }).sort((a, b) => a.start.localeCompare(b.start));
  console.table(rows.map((r) => r.row));
  return 'Cost in thousands of input tokens: written to the cache 2, read from it 0.1, an answer 5. Not the price of the model.';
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

if (args.usage) console.log(usage());
else if (!args.watch) console.log(look());
else for (;;) {
  console.clear();
  console.log(`${new Date().toLocaleTimeString()}\n\n${look()}`);
  await new Promise((resolve) => { setTimeout(resolve, EVERY_MS); });
}
