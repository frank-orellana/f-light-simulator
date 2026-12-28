// What the orchestrator's workers do now, read from their logs on this computer: it asks no agent, so it costs no tokens
// and disturbs nobody (docs/ORCHESTRATOR.md).
//   pnpm workers            the last 12 hours
//   pnpm workers --watch    again every 5 seconds, until stopped
//   pnpm workers --hours 48
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { help } from './help.ts';

help(import.meta.url);

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { watch: { type: 'boolean' }, hours: { type: 'string', default: '12' } },
});
const PROJECTS = join(homedir(), '.claude', 'projects');
/** No word for this long, in minutes: stuck, stopped with its session, or in one long command. */
const QUIET_MIN = 15;
const EVERY_MS = 5000;

interface Step { type: string; name?: string; text?: string; input?: Record<string, unknown> }
interface Line {
  type: string; timestamp?: string; effort?: string;
  message?: { id?: string; model?: string; content?: Step[]; usage?: { cache_read_input_tokens?: number; cache_creation_input_tokens?: number; output_tokens?: number } };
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

if (!args.watch) console.log(look());
else for (;;) {
  console.clear();
  console.log(`${new Date().toLocaleTimeString()}\n\n${look()}`);
  await new Promise((resolve) => { setTimeout(resolve, EVERY_MS); });
}
