// What a change can break, for pnpm check: which projects to check and which files to lint. Read from the
// sources themselves (imports, and paths written as text), as package.json does not tell all: the tools use
// files of the web app and of each other, and tests read other projects' files.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

/** A change here can break any project. */
const EVERYTHING = /^(pnpm-lock\.yaml|pnpm-workspace\.yaml|package\.json|eslint\.config\.mjs|packages\/core\/src\/.*|scripts\/(check\.mjs|scope\.ts)|(.*\/)?tsconfig[^/]*\.json)$/;
/** Types every file sees without importing them. */
const AMBIENT = /\bdeclare (global|module)\b/;
const SOURCE = /\.(ts|mjs|cjs|js|vue)$/;
const LINTED = /^(apps\/.*\/src\/.*\.(ts|vue)|packages\/core\/src\/.*\.ts)$/;
/** What an import may leave out of a file's name. */
const ENDINGS = ['', '.ts', '.vue', '.mjs', '.js', '/index.ts'];

/** Outside the repository, or so much of it that it says nothing. */
const TOO_WIDE = /^(\.\.?|\.\.\/.*|apps|apps\/tools|packages)$/;

/** Files by path, each with a mark of its content; read: a source's text. */
export interface Tree { files: Map<string, string>; read: (file: string) => string }

/** Paths a source names: each a file or a folder of the repository, or one that is not there (any more). */
export function pathsIn(file: string, text: string, project: string): string[] {
  const found = new Set<string>();
  for (const [, whole, end] of text.matchAll(/['"`]((?:\.\.?\/|@web\/|@f-light\/core\/|(?:apps|packages|content|scripts|docs)\/)[^'"`\n$?*]*)(.?)/g)) {
    const name = end === '*' || end === '$' ? whole.slice(0, whole.lastIndexOf('/') + 1) : whole; // the folder of a pattern
    if (/^[./]*$/.test(name)) continue; // a start for other paths
    if (name.startsWith('.')) {
      found.add(posix.join(posix.dirname(file), name));
      found.add(posix.join(project, name)); // read from the project's folder, where its scripts run
    } else {
      found.add(name.replace(/^@web\//, 'apps/web/src/').replace(/^@f-light\/core\//, 'packages/core/src/'));
    }
  }
  return [...found].map((path) => path.replace(/\/$/, '')).filter((path) => !TOO_WIDE.test(path));
}

export function createScope({ files, read }: Tree) {
  const projects = [...files.keys()].filter((f) => /^(apps|packages)\/.*\/package\.json$/.test(f)).map((f) => posix.dirname(f));
  projects.push('scripts');
  const projectOf = (file: string) => projects.filter((p) => file.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0];
  const links = new Map<string, { to: string[]; under: string[] }>();

  /** The files a source leads to, and the other paths it names: folders, and what is not there. */
  function linksOf(file: string) {
    let known = links.get(file);
    if (known) return known;
    known = { to: [], under: [] };
    links.set(file, known);
    if (!SOURCE.test(file)) return known;
    for (const path of pathsIn(file, read(file), projectOf(file) ?? '.')) {
      const hit = ENDINGS.map((end) => path + end).find((name) => files.has(name));
      if (hit) known.to.push(hit);
      else if (!projects.includes(path) || read(file).includes(`'${path}'`)) known.under.push(path); // '../web' alone is a start too
    }
    return known;
  }

  /** Whether a change to a file can change what is checked in a project. */
  function reachOf(project: string) {
    const reached = new Set<string>(), under = new Set<string>();
    const queue = [...files.keys()].filter((f) => projectOf(f) === project);
    for (let file = queue.pop(); file; file = queue.pop()) {
      if (reached.has(file)) continue;
      reached.add(file);
      const { to, under: folders } = linksOf(file);
      queue.push(...to);
      for (const folder of folders) under.add(folder);
    }
    return (file: string) => reached.has(file) || projectOf(file) === project
      || [...under].some((path) => file.startsWith(`${path}/`) || ENDINGS.some((end) => file === path + end));
  }

  const reaches = new Map<string, (file: string) => boolean>();
  function reachTo(project: string) {
    let reach = reaches.get(project);
    if (!reach) reaches.set(project, reach = reachOf(project));
    return reach;
  }

  /** The linted files whose types a change can alter: those changed, and all that lead to them. */
  function toLint(changed: string[]) {
    const from = new Map<string, string[]>();
    for (const file of files.keys()) for (const to of linksOf(file).to) from.set(to, [...(from.get(to) ?? []), file]);
    const seen = new Set<string>(), queue = [...changed];
    for (let file = queue.pop(); file; file = queue.pop()) {
      if (seen.has(file)) continue;
      seen.add(file);
      queue.push(...(from.get(file) ?? []));
    }
    return [...seen].filter((f) => LINTED.test(f) && files.has(f)).sort();
  }

  return {
    projects,
    /** Everything has to be checked, not only what the changed files lead to. */
    everything: (changed: string[]) => changed.some((f) => EVERYTHING.test(f)
      || (SOURCE.test(f) && files.has(f) && (f.endsWith('.d.ts') || AMBIENT.test(read(f))))),
    affected: (project: string, changed: string[]) => changed.some((f) => !isDoc(f, project) && reachTo(project)(f)),
    toLint,
    /** The content of all that a project's checks read (none: every source, or those under `folders`), in a few letters: the same, the same result. */
    mark(project: string | undefined, folders = /^/) {
      const hash = createHash('sha1');
      const reach = project ? reachTo(project) : (file: string) => folders.test(file) && (file.endsWith('.json') || SOURCE.test(file));
      for (const [file, content] of files) if (EVERYTHING.test(file) || reach(file)) hash.update(`${file} ${content}\n`);
      return hash.digest('hex');
    },
  };
}

/** A project's own notes; one that a source names is still read by it. */
const isDoc = (file: string, project: string) => file.endsWith('.md') && file.startsWith(`${project}/`);

/** The files as they are on disk, and those that differ from origin/main, committed or not (undefined: it is not known). */
export function fromGit(root: string): Tree & { changed: string[] | undefined } {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\0').filter(Boolean);
  const read = (file: string) => readFileSync(`${root}/${file}`, 'utf8');
  const files = new Map(git('ls-files', '-sz').map((line) => [line.slice(line.indexOf('\t') + 1), line.split(' ')[1]]));
  for (const file of [...git('diff', '--name-only', '-z'), ...git('ls-files', '--others', '--exclude-standard', '-z')]) {
    try {
      files.set(file, createHash('sha1').update(readFileSync(`${root}/${file}`)).digest('hex'));
    } catch {
      files.delete(file); // deleted, not committed yet
    }
  }
  let changed: string[] | undefined;
  try {
    const base = git('merge-base', 'HEAD', 'origin/main')[0].trim();
    changed = [...new Set([...git('diff', '--name-only', '--no-renames', '-z', base), ...git('ls-files', '--others', '--exclude-standard', '-z')])];
  } catch { /* no origin/main here */ }
  return { files, read, changed };
}
