// Moves finished items from docs/todo/*.md to the current week's done file, or appends a new
// finished item without opening the whole done file. Weekly files are named by the week's Monday
// (YYYY-MM-DD, matching docs/todo/WEEK-YYYY-MM-DD.md).
//
// Usage:
//   pnpm done add --section "<Heading>" "<text>" [--date YYYY-MM-DD]
//   pnpm done move <todo-file> "<substring>" [--section "<Heading>"] [--note "<extra>"] [--date YYYY-MM-DD]
//
// Examples:
//   pnpm done add --section "Bugs and checks" "Fixed stale tooltip on mobile (2026-12-27)."
//   pnpm done move docs/todo/bugs.md "stale tooltip" --section "Bugs and checks" --note "Fixed in Foo.vue"
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { help } from './help.ts';

help(import.meta.url);

const root = fileURLToPath(new URL('..', import.meta.url));
const doneDir = resolve(root, 'docs/others/done');
const doneIndex = resolve(root, 'docs/others/DONE.md');

const AREA_SECTIONS: Record<string, string> = {
  'bugs.md': 'Bugs and checks',
  'flight.md': 'Flight simulator',
  'controllers.md': 'Controller database',
  'trees.md': 'Trees and vegetation',
  'aircraft.md': 'Aircraft and modes',
  'maps.md': 'Maps',
  'screen.md': 'Screen and settings',
  'accounts.md': 'Accounts and online',
  'online.md': 'Accounts and online',
  'platforms.md': 'Platforms',
  'design.md': 'Screen and settings',
  'geodata.md': 'Geodata',
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function mondayOf(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diff = (day + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - diff);
  return dt.toISOString().slice(0, 10);
}

function addDays(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function parseFlags(args: string[]): { flags: Record<string, string>; positional: string[] } {
  const flags: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`Missing value for --${key}`);
      flags[key] = next;
      i++;
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

function ensureWeekFile(monday: string): string {
  const path = resolve(doneDir, `${monday}.md`);
  if (!existsSync(path)) {
    const sunday = addDays(monday, 6);
    const body = `# Done: week of ${monday}\n\nFinished items moved from \`docs/todo/\` during ${monday} to ${sunday}.\n`;
    writeFileSync(path, body, 'utf8');
    // Register in docs/others/DONE.md
    const index = readFileSync(doneIndex, 'utf8');
    const link = `- [Week of ${monday}](done/${monday}.md)`;
    if (!index.includes(`done/${monday}.md`)) {
      const lines = index.split('\n');
      const firstList = lines.findIndex((l) => l.startsWith('- ['));
      if (firstList >= 0) lines.splice(firstList, 0, link);
      else lines.push(link);
      writeFileSync(doneIndex, lines.join('\n'), 'utf8');
    }
  }
  return path;
}

function prependUnderSection(filePath: string, section: string, itemText: string) {
  const text = readFileSync(filePath, 'utf8');
  const lines = text.split('\n');
  const heading = `## ${section}`;
  const idx = lines.findIndex((l) => l.trim() === heading);
  const itemLines = itemText.trimEnd().split('\n');
  if (idx >= 0) {
    lines.splice(idx + 1, 0, ...itemLines);
  } else {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.push('', heading, ...itemLines, '');
  }
  writeFileSync(filePath, lines.join('\n').replace(/\n*$/, '\n'), 'utf8');
}

function formatDoneItem(raw: string, date: string, note?: string): string {
  let text = raw.replace(/^- \[[ xX]\] /, '- [x] ').trimEnd();
  if (note) {
    text = text.endsWith('.') ? `${text} ${note}` : `${text}: ${note}`;
  }
  if (!/\d{4}-\d{2}-\d{2}/.test(text)) {
    const lines = text.split('\n');
    const first = lines[0];
    const colon = first.indexOf(':');
    if (colon > 0 && colon < 90 && !first.startsWith('- [x] (')) {
      lines[0] = `${first.slice(0, colon)} (${date})${first.slice(colon)}`;
    } else if (lines[lines.length - 1].endsWith('.')) {
      lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)} (${date}).`;
    } else {
      lines[lines.length - 1] = `${lines[lines.length - 1]} (${date})`;
    }
    text = lines.join('\n');
  }
  return text;
}

function inferSection(todoPath: string): string | undefined {
  const base = todoPath.split(/[\\/]/).pop() ?? '';
  return AREA_SECTIONS[base];
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd) throw new Error('Expected subcommand: add or move (try pnpm done --help)');
  const { flags, positional } = parseFlags(rest);
  const date = flags.date ?? todayIso();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid date "${date}"; expected YYYY-MM-DD`);
  const monday = mondayOf(date);

  if (cmd === 'add') {
    const section = flags.section;
    const text = positional.join(' ').trim();
    if (!section) throw new Error('add requires --section "<Heading>"');
    if (!text) throw new Error('add requires item text');
    const item = formatDoneItem(text.startsWith('- [') ? text : `- [x] ${text}`, date);
    const weekFile = ensureWeekFile(monday);
    prependUnderSection(weekFile, section, item);
    console.log(`Added to docs/others/done/${monday}.md under "## ${section}".`);
    return;
  }

  if (cmd === 'move') {
    const [todoArg, ...needleParts] = positional;
    const needle = needleParts.join(' ').trim();
    if (!todoArg || !needle) throw new Error('move requires <todo-file> "<substring>"');
    const todoPath = resolve(root, todoArg);
    if (!existsSync(todoPath)) throw new Error(`File not found: ${todoArg}`);

    const lines = readFileSync(todoPath, 'utf8').split('\n');
    const items: { start: number; end: number; text: string }[] = [];
    for (let i = 0; i < lines.length; i++) {
      const m = /^(\s*)- \[ \] /.exec(lines[i]);
      if (!m) continue;
      const indent = m[1].length;
      let j = i + 1;
      while (j < lines.length) {
        const l = lines[j];
        if (/^#/.test(l)) break;
        const itemMatch = /^(\s*)- \[[ xX]\] /.exec(l);
        if (itemMatch && itemMatch[1].length <= indent) break;
        if (l.trim() === '' && j + 1 < lines.length && !/^\s+/.test(lines[j + 1])) break;
        j++;
      }
      while (j > i + 1 && lines[j - 1].trim() === '') j--;
      const block = lines.slice(i, j).join('\n');
      items.push({ start: i, end: j, text: block });
      i = j - 1;
    }

    const low = needle.toLowerCase();
    const matches = items.filter((it) => it.text.toLowerCase().includes(low));
    if (matches.length === 0) throw new Error(`No "- [ ]" item matching "${needle}" in ${todoArg}`);
    if (matches.length > 1) {
      const preview = matches.map((m) => `  L${m.start + 1}: ${m.text.split('\n')[0].slice(0, 100)}`).join('\n');
      throw new Error(`Ambiguous match (${matches.length} items) for "${needle}" in ${todoArg}:\n${preview}`);
    }

    const section = flags.section ?? inferSection(todoArg);
    if (!section) throw new Error(`Could not infer section for ${todoArg}; pass --section "<Heading>"`);

    const hit = matches[0];
    const dedented = hit.text.replace(/^ +/, (s) => s.slice(s.length));
    const item = formatDoneItem(dedented, date, flags.note);
    lines.splice(hit.start, hit.end - hit.start);
    writeFileSync(todoPath, lines.join('\n'), 'utf8');

    const weekFile = ensureWeekFile(monday);
    prependUnderSection(weekFile, section, item);
    console.log(`Moved item from ${todoArg}:L${hit.start + 1} to docs/others/done/${monday}.md under "## ${section}".`);
    return;
  }

  throw new Error(`Unknown subcommand "${cmd}". Use add or move (try pnpm done --help).`);
}

main();
