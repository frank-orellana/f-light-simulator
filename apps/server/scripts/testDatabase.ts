// The test server's database: a copy of it here, and a copy put back. The files of bug reports are not in it.
//   pnpm test-site backup          to ~/.f-light/backups/api-test/TIME.sqlite, while the API runs
//   pnpm test-site restore FILE    in place of the one there, which stays in /srv/f-light/backups on that machine; it asks first
// It holds what players gave us, e-mail addresses too: never into the repo, and delete copies that are no longer needed.
import { once } from 'node:events';
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { help } from '../../../scripts/help.ts';
import { connection, run } from './testMachine.ts';

help(import.meta.url);
const [what, file, ...more] = process.argv.slice(2);
if (more.length || (what === 'restore' ? !file : what !== 'backup' || file)) stop('pnpm test-site backup, or pnpm test-site restore FILE');

interface Look { migrations: string[]; rows: Record<string, number> }
const tool = join(import.meta.dirname, '../node/database.ts'), toolText = readFileSync(tool, 'utf8');
const { ssh } = connection();

function stop(why: string): never {
  console.error(why);
  process.exit(1);
}
/** database.ts on that machine, as the user the API runs as: no other may read its data. */
const there = (command: 'look' | 'copy', out?: number) =>
  ssh(`cd / && sudo -u f-light /opt/node/bin/node --input-type=module-typescript - ${command} /srv/f-light/data/f-light.sqlite`, { input: toolText, out });
const lookHere = (path: string) => JSON.parse(run(process.execPath, [tool, 'look', path])) as Look;
const lookThere = () => JSON.parse(there('look')) as Look;
const summary = ({ migrations, rows }: Look) => `${Object.entries(rows).filter(([, n]) => n).map(([table, n]) => `${table} ${n}`).join(', ') || 'no rows'}; up to ${migrations.at(-1)}`;

function backUp(): void {
  const folder = join(homedir(), '.f-light/backups/api-test'), to = join(folder, `${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}.sqlite`), part = `${to}.part`;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  try {
    const out = openSync(part, 'w', 0o600);
    try { there('copy', out); } finally { closeSync(out); }
    const copy = lookHere(part);
    renameSync(part, to);
    console.log(`${to} (${(statSync(to).size / 1e6).toFixed(1)} MB)\n${summary(copy)}`);
  } finally { rmSync(part, { force: true }); }
}

async function restore(from: string): Promise<void> {
  const copy = lookHere(from), now = lookThere();
  const known = ssh('ls /srv/f-light/app/migrations').split('\n'), unknown = copy.migrations.filter((name) => !known.includes(name));
  if (unknown.length) stop(`Nothing was changed: the API there is older than this copy (it has no ${unknown.join(', ')}). Deploy a newer one first: pnpm test-site deploy-api`);
  console.log(`There now: ${summary(now)}\nThe copy:  ${summary(copy)}`);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await Promise.race([ask.question('What was saved since that copy is gone then. Type restore to go on: '), once(ask, 'close').then(() => '')]);
  ask.close();
  if (answer.trim() !== 'restore') stop('Nothing was changed.');
  ssh('rm -f ~/restore.sqlite && umask 077 && cat > ~/restore.sqlite', { input: readFileSync(from) }); // no other user there may read it
  const aside = ssh('bash -s', { input: readFileSync(join(import.meta.dirname, '../node/restore.sh'), 'utf8') }).trim();
  const after = lookThere();
  console.log(`Restored, and the API runs: ${summary(after)}\nThe database from before: ${aside} on that machine`);
  const fewer = Object.entries(copy.rows).filter(([table, n]) => (after.rows[table] ?? 0) < n);
  if (fewer.length) console.log(`Fewer rows than in the copy, by a migration or the clean-up of old rows at the start: ${fewer.map(([table, n]) => `${table} ${n} -> ${after.rows[table] ?? 'no table'}`).join(', ')}`);
}

if (what === 'backup') backUp();
else await restore(resolve(process.env.INIT_CWD ?? '.', file)); // pnpm runs this in the repo's folder, wherever it was typed
