// The copies of the repo on this computer (cadet-env-0, -1 ...), shared between agents and people: Claude, Codex, Gemini, Frank.
// Two at work in one copy overwrite each other, so take a copy before changing anything in it, and give it back after.
// Locks: ../data/misc/copy-locks.json beside the copies (COPY_LOCKS overrides the folder); they run out on their own.
//
//   pnpm copies                                      who holds each copy, and what work lies in it
//   pnpm copies lock COPY --by NAME --why "..." [--for 8h] [--force]
//   pnpm copies unlock COPY --by NAME [--force]
//
// COPY: 2, or cadet-env-2. NAME: who you are, as another would look for you ("Codex", "Claude: trees session").
// Locking again with the same NAME extends it. A copy someone else holds is refused (exit code 2), and so is one that
// nobody holds but that has uncommitted or unpushed work: ask whose it is; --force only when it is yours or was given to you.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { copyRoot, describe, fail, Held, lockFile, newLock, parseLength, takeOption } from './locks.mjs';

/** A day's work; a stopped agent's copy is free again by the next. */
const DEFAULT_FOR = '8h';
const PARENT = dirname(copyRoot());
const locks = lockFile(process.env.COPY_LOCKS || resolve(PARENT, 'data', 'misc'), 'copy');

const args = process.argv.slice(2);
const by = takeOption(args, 'by'), why = takeOption(args, 'why'), length = takeOption(args, 'for');
const force = takeOption(args, 'force') === true;
const [command = 'status', wanted] = args;

const packageName = (folder) => {
  try { return JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).name; } catch { return undefined; }
};
const copies = () => {
  const ours = packageName(copyRoot());
  return readdirSync(PARENT).filter((name) => existsSync(join(PARENT, name, '.git')) && packageName(join(PARENT, name)) === ours);
};
const git = (copy, ...a) => execFileSync('git', ['-C', join(PARENT, copy), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** What would be lost or mixed up if another began here. */
function work(copy) {
  const files = git(copy, 'status', '--porcelain').split('\n').filter(Boolean).length;
  // Not on any branch of the server, whether or not this branch follows one.
  const commits = Number(git(copy, 'rev-list', '--count', 'HEAD', '--not', '--remotes'));
  return [files && `${files} uncommitted file${files > 1 ? 's' : ''}`, commits && `${commits} unpushed commit${commits > 1 ? 's' : ''}`].filter(Boolean).join(', ');
}

function find() {
  const all = copies();
  const copy = all.find((name) => name === wanted || name === `cadet-env-${wanted}`);
  if (!copy) throw new Error(`Which copy? ${all.join(', ')}`);
  return copy;
}
function name() {
  if (typeof by !== 'string') throw new Error('Say who you are, so others know whom to ask: --by "Codex", --by "Claude: trees session".');
  return by;
}

function status() {
  const held = locks.read();
  for (const copy of copies()) {
    const left = work(copy);
    const state = held[copy] ? describe(held[copy]) : left ? 'NOT HELD, but has work: ask before using it' : 'free';
    console.log(`${copy} [${git(copy, 'branch', '--show-current') || 'no branch'}]: ${state}${left ? `; ${left}` : ''}`);
  }
}

function lock() {
  const copy = find(), who = name(), ms = parseLength(length ?? DEFAULT_FOR);
  if (typeof why !== 'string') throw new Error('Say what for: --why "..."');
  locks.change((held) => {
    const now = held[copy];
    if (now && now.by !== who && !force) throw new Held(`${copy} is ${describe(now)}. Take another (pnpm copies), or ask.`);
    const left = now ? '' : work(copy);
    if (left && !force) throw new Held(`Nobody holds ${copy}, but it has work in it: ${left}. If it is yours, add --force; else take another or ask.`);
    held[copy] = newLock(who, why, ms, now);
    console.log(`${copy} is yours: ${describe(held[copy])}.\nStart with: git pull --rebase. When done: pnpm copies unlock ${copy} --by "${who}"`);
  });
}

function unlock() {
  const copy = find(), who = name();
  locks.change((held) => {
    const now = held[copy];
    if (now && now.by !== who && !force) throw new Held(`${copy} is ${describe(now)}, not yours (${who}).`);
    delete held[copy];
    const left = work(copy);
    console.log(`${copy} ${now ? 'given back' : 'was free'}.${left ? ` It still has ${left}: push or remove yours, or others are told to ask.` : ''}`);
  });
}

try {
  if (command === 'status') status();
  else if (command === 'lock') lock();
  else if (command === 'unlock') unlock();
  else throw new Error(`Not a command: ${command}. status, lock COPY or unlock COPY.`);
} catch (err) { fail(err); }
