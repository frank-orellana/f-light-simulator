// What the agents' work cost, by kind of work, from the logs of their conversations: `pnpm workers --cost` (workers.ts),
// and the reading of those logs for the rest of workers.ts.
import { closeSync, openSync, readSync } from 'node:fs';

export interface Block { type: string; name?: string; text?: string; input?: Record<string, unknown> }
export interface Usage { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; output_tokens?: number }
export interface Line {
  type: string; subtype?: string; timestamp?: string; effort?: string;
  message?: { id?: string; model?: string; content?: Block[]; usage?: Usage };
}

export const parse = <T>(text: string): T | null => { try { return JSON.parse(text) as T; } catch { return null; } }; // its last line may be half written
/** The lines of a log, a part at a time: a long session's is larger than the longest string Node can hold (512 MB). */
export function* linesOf(log: string): Generator<string> {
  const file = openSync(log, 'r'), part = Buffer.allocUnsafe(16 * 1024 * 1024);
  let rest: Buffer[] = [];
  try {
    for (let read; (read = readSync(file, part)) > 0;) {
      const end = part.lastIndexOf(10, read - 1);
      if (end < 0) { rest.push(Buffer.from(part.subarray(0, read))); continue; }
      yield* Buffer.concat([...rest, part.subarray(0, end)]).toString('utf8').split('\n');
      rest = [Buffer.from(part.subarray(end + 1, read))];
    }
    yield Buffer.concat(rest).toString('utf8');
  } finally { closeSync(file); }
}

/** Prices in units of one input token: written to the cache for an hour 2, read from it 0.1, an answer 5. The same for every model,
 *  so a figure compares ways of working, not models. */
export const COST = { write: 2, read: 0.1, output: 5 };
export const weighted = (u: Usage) => (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) * COST.write
  + (u.cache_read_input_tokens ?? 0) * COST.read + (u.output_tokens ?? 0) * COST.output;

export type Who = 'session' | 'worker';
interface Tool { name: string; input: Record<string, unknown> }
/** One answer of the model: `gap` is the time since the conversation's answer before it. */
export interface Step { who: Who; conversation: string; at: number; gap: number; usage: Usage; tools: Tool[] }

/** The answers in one conversation's log. `seen`: the ids counted already, as a log may copy another's answers. */
export function stepsOf(lines: Iterable<string>, who: Who, conversation: string, seen = new Set<string>()): Step[] {
  const own = new Map<string, Step>();
  let before = 0;
  for (const text of lines) {
    // Only these lines are parsed and kept: a log is mostly tool results and pictures.
    if (!text.includes('"assistant"')) continue;
    const line = parse<Line>(text);
    const { id, model, usage, content } = (line?.type === 'assistant' && line.message) || {};
    if (!id || !usage || !model?.startsWith('claude') || (seen.has(id) && !own.has(id))) continue;
    const at = Date.parse(line!.timestamp ?? '');
    let step = own.get(id);
    if (!step) own.set(id, step = { who, conversation, at, gap: before ? at - before : 0, usage, tools: [] });
    seen.add(id);
    step.usage = usage; // the last line of an answer has its whole usage
    before = at;
    for (const block of content ?? []) if (block.type === 'tool_use') step.tools.push({ name: block.name ?? '', input: block.input ?? {} });
  }
  return [...own.values()];
}

const WAITING = 'waiting/reading logs', DEVICES = 'devices (adb, tabs, locks)';
/** `pnpm job` and `pnpm devices starts`: kinds of their own, but waiting and devices all the same when periods are compared. */
const JOBS = 'job runner', STARTS = 'device starts';
const WAITS = [WAITING, JOBS], DEVICE_WORK = [DEVICES, STARTS];

/** By what stands anywhere in a step's calls; the first that matches. */
const KINDS: [RegExp, string][] = [
  [/for_frank|ffcp|ffe\d+|ff_\w+/, 'for_frank.md'],
  [/^(?![\s\S]*git (push|diff|show))[\s\S]*orchestrator\.md/, 'orchestrator log'],
  [/"file_path":"[^"]*\.(png|jpe?g|webp)/i, 'look at pictures'],
  [/pnpm (-s )?shot|sheet\.mjs|px2?\.mjs|pair\.mjs|sharp/, 'make/compare pictures'],
  [/pnpm (-s )?(bench|prof)|bench\.ts/, 'bench runs'],
  [/adb|questawake|phoneView|devices/, DEVICES],
  [/gh (run|pr|api)|--github/, 'GitHub checks/PRs'],
  [/pnpm (-s )?(check|test|tidy|ship|typecheck|playthrough)|vitest|vue-tsc/, 'checks/tests'],
  [/pnpm (-s )?copies|pnpm (-s )?workers|pnpm load/, 'copies/load/workers'],
  [/draftall|stage\d|geodata|F_LIGHT_PLACES|places build/, 'map bakes'],
  [/test-site|checkpoint/, 'checkpoints'],
  [/sleep |until |tail |tasks\/|\.output/, WAITING],
  [/git (diff|show|log|range-diff)/, 'reading diffs'],
  [/git /, 'git merge/commit/push'],
  [/^(Edit|Write)/, 'editing'],
  [/^(Read|Grep|Glob)|sed -n|grep|cat |outline|rg /, 'reading code/docs'],
  [/^(SendMessage|Agent|mcp__memory)/, 'messages, memory'],
  [/node |\.mjs|\.mts/, 'own scripts'],
];

const commandOf = (tool: Tool) => (tool.name === 'Bash' || tool.name === 'PowerShell' ? String(tool.input.command ?? '') : '');

export function kindOf(tools: Tool[]): string {
  if (!tools.length) return 'text only (replies, reports)';
  // The new commands only as commands, or files they wrote: a text that names them is not their use.
  const used = tools.map((tool) => `${commandOf(tool)} ${String(tool.input.file_path ?? '')}`).join(' ');
  if (/\bpnpm (-s )?devices (-s )?starts\b|\.f-light[\\/]+starts\b/.test(used)) return STARTS;
  if (/\bpnpm (-s )?job\b|\.f-light[\\/]+jobs\b/.test(used)) return JOBS;
  const all = tools.map((tool) => `${tool.name} ${JSON.stringify(tool.input)}`).join(' ');
  return KINDS.find(([pattern]) => pattern.test(all))?.[1] ?? 'other';
}

/** A command left to run while the agent goes on, and not one that only waits. */
function startsJob(tool: Tool): boolean {
  const command = commandOf(tool).replace(/^\s*(cd\s+[^;&]+(;|&&)\s*)+/, '');
  if (/\bpnpm (-s )?job run\b/.test(command)) return true;
  return !!command && tool.input.run_in_background === true && !/^\s*(sleep|until|while|tail)\b|\bpnpm (-s )?job wait\b/.test(command);
}

const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** How long a conversation's cache lasts. */
const CACHE_MS: Record<Who, number> = { worker: 5 * MINUTE, session: HOUR };
/** The whole conversation written to the cache anew. */
const anew = (u: Usage) => (u.cache_creation_input_tokens ?? 0) > 40_000 && (u.cache_read_input_tokens ?? 0) < 60_000;

interface Sum { steps: number; tokens: number }
const add = (sum: Sum, tokens: number) => { sum.steps += 1; sum.tokens += tokens; };

export interface Report {
  since: string; until: string;
  conversations: Record<Who, number>;
  all: Record<Who, Sum>;
  kinds: Record<Who, Record<string, Sum>>;
  /** Written anew because the wait outlived the cache. */
  expired: Record<Who, Sum>;
  workerHours: number;
  /** Background commands started, and the steps spent looking at them or waiting. */
  jobs: number; looks: number;
  /** Commits of the period that are on main; not merges. Null: git could not tell. */
  commits: number | null;
}

export function measure(steps: Step[], since: number, until: number, commits: number | null): Report {
  const empty = (): Sum => ({ steps: 0, tokens: 0 });
  const report: Report = {
    since: new Date(since).toISOString(), until: new Date(until).toISOString(), conversations: { session: 0, worker: 0 },
    all: { session: empty(), worker: empty() }, kinds: { session: {}, worker: {} }, expired: { session: empty(), worker: empty() },
    workerHours: 0, jobs: 0, looks: 0, commits,
  };
  const conversations: Record<Who, Set<string>> = { session: new Set(), worker: new Set() };
  for (const step of steps) {
    if (step.at < since || step.at > until) continue;
    const { who } = step, tokens = weighted(step.usage), kind = kindOf(step.tools);
    conversations[who].add(step.conversation);
    add(report.all[who], tokens);
    add(report.kinds[who][kind] ??= empty(), tokens);
    if (anew(step.usage) && step.gap >= CACHE_MS[who]) add(report.expired[who], tokens - weighted({ ...step.usage, cache_creation_input_tokens: 0 }));
    // A worker's time: what lies between its answers, without the pauses of over an hour, after which it was called again.
    if (who === 'worker' && step.gap <= HOUR) report.workerHours += Math.min(step.gap, step.at - since) / HOUR;
    const started = step.tools.filter(startsJob).length;
    report.jobs += started;
    if (!started && WAITS.includes(kind)) report.looks += 1;
  }
  for (const who of ['session', 'worker'] as const) report.conversations[who] = conversations[who].size;
  return report;
}

const total = (report: Report) => report.all.session.tokens + report.all.worker.tokens;
const tokensOf = (report: Report, who: Who, kinds: string[]) => kinds.reduce((sum, kind) => sum + (report.kinds[who][kind]?.tokens ?? 0), 0);
const over = (a: number, b: number | null) => (b ? a / b : null);

/** A figure of a report; null where there is nothing to divide by. `unit` follows it. */
interface Figure { label: string; value: number | null; unit: string; digits: number }

/** The figures that do not grow with the amount of work: these compare two periods. */
export function rates(report: Report): Figure[] {
  const all = total(report), percent = (tokens: number) => over(100 * tokens, all);
  const both = (kinds: string[]) => percent(tokensOf(report, 'session', kinds) + tokensOf(report, 'worker', kinds));
  const expired = report.expired.session.steps + report.expired.worker.steps;
  const expiredTokens = report.expired.session.tokens + report.expired.worker.tokens;
  const figure = (label: string, value: number | null, unit: string, digits = 1): Figure => ({ label, value, unit, digits });
  return [
    figure('waiting, share of all tokens', both(WAITS), '%'),
    figure('  of it by workers', percent(tokensOf(report, 'worker', WAITS)), '%'),
    figure('devices, share of all tokens', both(DEVICE_WORK), '%'),
    figure('  of it by workers', percent(tokensOf(report, 'worker', DEVICE_WORK)), '%'),
    figure('expired caches, share of all tokens', percent(expiredTokens), '%'),
    figure('weighted tokens per worker step', over(report.all.worker.tokens / 1e3, report.all.worker.steps), 'k'),
    figure('weighted tokens per worker hour', over(report.all.worker.tokens / 1e6, report.workerHours), 'M', 2),
    figure('weighted tokens per merged commit', over(all / 1e6, report.commits), 'M', 2),
    figure('expired caches per worker hour', over(expired, report.workerHours), '', 2),
    figure('looks per job', over(report.looks, report.jobs), '', 2),
  ];
}

/** The figures that do. */
function totals(report: Report): Figure[] {
  const figure = (label: string, value: number | null, unit = '', digits = 0): Figure => ({ label, value, unit, digits });
  return [
    figure('weighted tokens, all', total(report) / 1e6, 'M', 2),
    figure('  sessions', report.all.session.tokens / 1e6, 'M', 2),
    figure('  workers', report.all.worker.tokens / 1e6, 'M', 2),
    figure('worker steps', report.all.worker.steps),
    figure('worker hours', report.workerHours, '', 1),
    figure('workers', report.conversations.worker),
    figure('merged commits', report.commits),
    figure('expired caches', report.expired.session.steps + report.expired.worker.steps),
    figure('jobs started', report.jobs),
    figure('looks', report.looks),
  ];
}

const shown = ({ value, unit, digits }: Figure) => (value === null ? '-' : `${value.toFixed(digits)}${unit && ` ${unit}`}`);
const local = (iso: string) => new Date(iso).toLocaleString('sv').slice(0, 16);
const period = (report: Report) => `${local(report.since)} to ${local(report.until)}`;

export function show(report: Report): string {
  const all = total(report), kinds = [...new Set(Object.values(report.kinds).flatMap(Object.keys))];
  const sum = (who: Who, kind: string) => report.kinds[who][kind] ?? { steps: 0, tokens: 0 };
  const rows = kinds.map((kind) => [kind, sum('session', kind), sum('worker', kind)] as const)
    .sort((a, b) => b[1].tokens + b[2].tokens - a[1].tokens - a[2].tokens);
  const cell = (s: Sum) => `${String(s.steps).padStart(6)} ${(s.tokens / 1e6).toFixed(2).padStart(7)}`;
  return [
    `Cost from ${period(report)}: weighted tokens (input 1, cache write 2, cache read 0.1, answer 5)`,
    ...[...totals(report), ...rates(report)].map((f) => `  ${f.label.padEnd(38)} ${shown(f).padStart(10)}`),
    '',
    `${'kind'.padEnd(30)} ${'session: steps M'.padStart(14)}  ${'worker: steps M'.padStart(14)}  share`,
    ...rows.map(([kind, s, w]) => `${kind.padEnd(30)} ${cell(s).padStart(16)}  ${cell(w).padStart(15)}  ${(100 * (s.tokens + w.tokens) / all).toFixed(1).padStart(5)} %`),
  ].join('\n');
}

export function compare(before: Report, now: Report, name: string): string {
  const change = (a: Figure, b: Figure) => {
    if (a.value === null || b.value === null) return '';
    if (a.unit === '%') return `${b.value >= a.value ? '+' : ''}${(b.value - a.value).toFixed(1)} points`;
    return a.value ? `${b.value >= a.value ? '+' : ''}${(100 * (b.value / a.value - 1)).toFixed(0)} %` : '';
  };
  const table = (a: Figure[], b: Figure[], changes: boolean) => a.map((f, i) => `  ${f.label.padEnd(38)} ${shown(f).padStart(10)} ${shown(b[i]).padStart(10)}  ${changes ? change(f, b[i]) : ''}`.trimEnd());
  return [
    `${name} (${period(before)}) against ${period(now)}`,
    `${''.padEnd(40)} ${'before'.padStart(10)} ${'now'.padStart(10)}  change`,
    ...table(rates(before), rates(now), true),
    'Totals (the amount of work differs):',
    ...table(totals(before), totals(now), false),
  ].join('\n');
}

/** A time as given: UTC with Z (or an offset), else this computer's; a date alone is its midnight, a time alone today's. */
export function timeOf(text: string, now = new Date()): number {
  let full = text.trim().replace(' ', 'T');
  if (/^\d{1,2}:\d\d(:\d\d)?$/.test(full)) full = `${now.toLocaleDateString('sv')}T${full.padStart(full.indexOf(':') === 1 ? full.length + 1 : full.length, '0')}`;
  else if (/^\d{4}-\d\d-\d\d$/.test(full)) full = `${full}T00:00`;
  const time = /^\d{4}-\d\d-\d\dT/.test(full) ? Date.parse(full) : NaN;
  if (Number.isNaN(time)) throw new Error(`"${text}" is no time: use 2027-01-01T10:00:00Z, "2027-01-01 05:00" or 05:00.`);
  return time;
}
