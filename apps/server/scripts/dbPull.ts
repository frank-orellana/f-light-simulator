// Snapshot the D1 database into data/f-light.sqlite for DBeaver or any SQLite tool.
//   pnpm db:pull           production (needs `wrangler login`)
//   pnpm db:pull --local   the local `wrangler dev` database
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { help } from '../../../scripts/help.ts';

help(import.meta.url);

const serverDir = fileURLToPath(new URL('..', import.meta.url));
const where = process.argv.includes('--local') ? '--local' : '--remote';
const SQL = 'data/f-light.sql';
const DB = 'data/f-light.sqlite';
const TMP = 'data/f-light.sqlite.tmp';
process.chdir(serverDir);
mkdirSync('data', { recursive: true });

// Run wrangler's JS entry with this Node: no shell, so arguments are passed as-is.
const wrangler = 'node_modules/wrangler/bin/wrangler.js';
const exported = spawnSync(
  process.execPath, [wrangler, 'd1', 'export', 'f-light', where, '--output', SQL, '-y'],
  { stdio: 'inherit' },
);
if (exported.status !== 0) process.exit(exported.status ?? 1);

rmSync(TMP, { force: true });
const db = new DatabaseSync(TMP);
db.exec(readFileSync(SQL, 'utf8'));
const { n } = db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number };
db.close();

try {
  rmSync(DB, { force: true });
  renameSync(TMP, DB);
} catch {
  console.error(`\nCould not replace ${DB}: it is probably open in DBeaver. Disconnect it and run again.`);
  process.exit(1);
}
console.log(`\n${n} events (${where.slice(2)}) -> ${join(serverDir, DB)}`);
