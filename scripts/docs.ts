// What AGENTS.md and docs/ name has to be there: links, headings, files and pnpm commands. Part of pnpm check; not docs/others, which tells of
// what was. Says each line that is wrong.
//   node scripts/docs.ts
// A file is found by the end of its path (`render/field.ts`), or with core/ for packages/core/src; a name alone only if it is of code, as the
// others are mostly made by a tool. After a document's name, words in quotes have to be in it: (PERFORMANCE.md, "Measure the S21 Ultra").
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { help } from './help.ts';

/** The repository as the documents see it: its files by path, and what each root command can be followed by. */
export interface Repo {
  files: ReadonlySet<string>;
  read: (file: string) => string;
  /** The scripts of each package by name; '' is the root's. */
  scripts: ReadonlyMap<string, readonly string[]>;
  /** The first words of a command that has several (group.ts), and whether it also runs without one. */
  groups: ReadonlyMap<string, { words: readonly string[]; alone: boolean }>;
}
export interface Fault { file: string; line: number; what: string }

/** pnpm's own. */
const PNPM = new Set(['add', 'approve-builds', 'audit', 'config', 'dedupe', 'dlx', 'exec', 'i', 'import', 'install', 'licenses', 'list', 'outdated', 'patch', 'publish', 'remove', 'run', 'store', 'up', 'update', 'why']);
/** A name like a file's, with a folder or without one: what a path in a document has to look like to be looked for. */
const FILE = /^(?:\.{1,2}\/)*[\w@.-]+(?:\/[\w@.-]+)*\.(?:ts|mjs|cjs|js|vue|md|json|css|html|yml|yaml|sql|toml|java|gradle|xml|svg|webmanifest)$/;

/** Not kept in this repository. */
const MADE = /^(?:node_modules|dist|data)\/|YYYY|^\.\.\/\.\.\//;

/** A heading as GitHub makes its anchor. */
export const anchor = (heading: string) => heading.toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replaceAll(' ', '-');

/** A document's lines, those within a fence marked. */
function linesOf(text: string) {
  let fenced = false;
  return text.split(/\r?\n/).map((line) => {
    const fence = /^\s*(```|~~~)/.test(line), code = fenced && !fence;
    if (fence) fenced = !fenced;
    return { line, code };
  });
}
function anchorsOf(text: string) {
  const found = new Set<string>(), times = new Map<string, number>();
  for (const { line, code } of linesOf(text)) {
    const heading = code ? undefined : /^ {0,3}#{1,6}\s+(.*?)\s*#*$/.exec(line)?.[1], name = heading === undefined ? undefined : anchor(heading);
    for (const [, id] of line.matchAll(/<[^>]+\s(?:id|name)="([^"]+)"/g)) found.add(id);
    if (name === undefined) continue;
    const before = times.get(name) ?? 0;
    found.add(before ? `${name}-${before}` : name);
    times.set(name, before + 1);
  }
  return found;
}
/** Words as they are compared: without marks, and a line's end as a space. */
const plain = (text: string) => text.replace(/[`*_]/g, '').replace(/\s+/g, ' ').toLowerCase();

export function faults(docs: readonly string[], repo: Repo): Fault[] {
  const out: Fault[] = [], anchors = new Map<string, Set<string>>(), words = new Map<string, string>();
  /** Every end of every path: `render/field.ts` is a file of apps/web/src. */
  const ends = new Set<string>();
  for (const file of repo.files) {
    const parts = file.replace(/^packages\/core\/src\//, 'packages/core/src/core/').split('/');
    ends.add(file);
    parts.forEach((_, i) => ends.add(parts.slice(i).join('/'))); // core/rtin.ts too: what the documents call packages/core/src/rtin.ts
  }
  const folders = new Set<string>();
  for (const file of repo.files) for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir)) folders.add(dir);
  const isThere = (path: string) => repo.files.has(path) || folders.has(path.replace(/\/$/, ''));

  for (const file of docs) {
    const text = repo.read(file), folder = posix.dirname(file);
    const say = (line: number, what: string) => out.push({ file, line, what });
    linesOf(text).forEach(({ line, code }, i) => {
      const at = i + 1;
      if (!code) for (const [, target] of line.replace(/`[^`]*`/g, '').matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
        if (/^[a-z][a-z+.-]*:/i.test(target)) continue;
        const [path, hash] = target.split('#'), to = path ? posix.normalize(posix.join(folder, decodeURIComponent(path))) : file;
        if (path && !isThere(to)) say(at, `no file for the link ${target}`);
        else if (hash && to.endsWith('.md')) {
          if (!anchors.has(to)) anchors.set(to, anchorsOf(repo.read(to)));
          if (!anchors.get(to)!.has(hash.toLowerCase())) say(at, `no heading for the link ${target}`);
        }
      }
      for (const [, span] of code ? [] : line.matchAll(/`([^`]+)`/g)) {
        const path = span.replace(/:\d+(?:-\d+)?$/, '');
        if (!FILE.test(path) || MADE.test(path) || (!path.includes('/') && !/\.(?:ts|mjs|cjs|vue)$/.test(path))) continue;
        const near = posix.normalize(posix.join(folder, path));
        if (!repo.files.has(near) && !ends.has(path.replace(/^(?:\.{1,2}\/)+/, ''))) say(at, `no file ${path}`);
      }
      for (const command of code ? [line] : [...line.matchAll(/`([^`]+)`/g)].map(([, span]) => span)) {
        for (const [, rest] of command.matchAll(/(?:^|[\s;&|(])pnpm\s+([^;&|)#]*)/g)) {
          const wrong = commandFault(rest.trim().split(/\s+/), repo);
          if (wrong) say(at, wrong);
        }
      }
    });
    // "(PERFORMANCE.md, "Measure the S21 Ultra")": the words have to be in that document.
    for (const found of text.matchAll(/`?((?:[\w-]+\/)*[\w-]+\.md)`?(?:,\s+|\s+\(|:\s+)"([^"]{3,120})"/g)) {
      const [, name, title] = found, line = text.slice(0, found.index).split('\n').length;
      const to = [posix.normalize(posix.join(folder, name)), name, posix.join('docs', name)].find((path) => repo.files.has(path));
      if (!to) { say(line, `no file ${name}`); continue; }
      if (!words.has(to)) words.set(to, plain(repo.read(to)));
      if (!words.get(to)!.includes(plain(title).replace(/[.,]$/, ''))) say(line, `no "${title.replace(/\s+/g, ' ')}" in ${name}`);
    }
  }
  return out;
}

/** What is wrong with the words after pnpm, if anything. */
function commandFault(words: string[], { scripts, groups }: Repo): string | undefined {
  let own = '';
  const left = [...words];
  while (left[0]?.startsWith('-')) {
    const option = left.shift()!;
    if (option === '--filter' || option === '-F' || option === '-C' || option === '--dir') own = left.shift() ?? '';
    else if (option === '-r' || option === '--recursive') own = '*';
  }
  if (left[0] === 'run') left.shift();
  const name = left[0]?.replace(/[.,:]+$/, '');
  if (!name || !/^[a-z][\w:-]*$/.test(name) || PNPM.has(name)) return undefined;
  if (own && own !== '*' && /^[@\w/.-]+$/.test(own) && !own.startsWith('.') && !scripts.has(own)) return `no package ${own}`;
  const known = own === '*' ? [...scripts.values()].flat() : scripts.get(own);
  if (known && !known.includes(name)) return `no command pnpm ${own && own !== '*' ? `--filter ${own} ` : ''}${name}`;
  const group = own ? undefined : groups.get(name), next = left[1];
  if (group && next && /^[a-z][a-z-]*$/.test(next) && !group.words.includes(next)) return `no command pnpm ${name} ${next}`;
  return undefined;
}

export function repoAt(root: string): Repo {
  const files = new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter((file) => file && existsSync(resolve(root, file))));
  const read = (file: string) => readFileSync(resolve(root, file), 'utf8'), scripts = new Map<string, string[]>();
  for (const file of files) if (/(^|\/)package\.json$/.test(file)) {
    const { name, scripts: own = {} } = JSON.parse(read(file)) as { name?: string; scripts?: Record<string, string> };
    scripts.set(file === 'package.json' ? '' : name ?? file, Object.keys(own));
  }
  const groups = new Map<string, { words: string[]; alone: boolean }>(), source = read('scripts/group.ts');
  for (const [, name, body] of source.matchAll(/^ {2}'?([\w-]+)'?: \{\n([\s\S]*?)^ {2}\},/gm)) {
    groups.set(name, { words: [...body.matchAll(/^ {4}'?([\w-]+)'?: \{/gm)].map(([, word]) => word), alone: new RegExp(`USUAL[^\\n]*\\b${name}:`).test(source) });
  }
  return { files, read, scripts, groups };
}

if (import.meta.main) {
  help(import.meta.url);
  const repo = repoAt(resolve(import.meta.dirname, '..'));
  const docs = [...repo.files].filter((file) => file === 'AGENTS.md' || (/^docs\/.*\.md$/.test(file) && !file.startsWith('docs/others/')));
  const found = faults(docs, repo);
  for (const { file, line, what } of found) console.log(`${file}:${line}  ${what}`);
  console.log(`${docs.length} documents, ${found.length} faults`);
  process.exitCode = found.length ? 1 : 0;
}
