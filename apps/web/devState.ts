// GET /dev-state on the dev server: which copy of the repo it serves, and the code not committed, for a bug report
// (src/platform/bugReport.ts). Anyone who can open that server can read the code from it already.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

const run = promisify(execFile);
const MOST = 900_000; // under what a report takes (core bugReport.ts, BUG_FILES.changes)
/** New files up to this size come whole: a diff leaves them out. */
const NEW_FILE = 100_000;

export async function devState(repo: string) {
  const git = async (...args: string[]) => (await run('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 50_000_000 })).stdout.trimEnd();
  const [branch, commit, status, diff, added] = await Promise.all([
    git('branch', '--show-current'), git('log', '-1', '--format=%h %cI %s'), git('status', '--porcelain'), git('diff', 'HEAD'),
    git('ls-files', '--others', '--exclude-standard'),
  ]);
  const news = await Promise.all(added.split('\n').filter((f) => /\.(ts|vue|js|mjs|css|json|sql|html)$/.test(f)).slice(0, 50).map(async (file) => {
    const text = await readFile(join(repo, file), 'utf8').catch(() => '');
    return text && text.length < NEW_FILE ? `\n=== new file ${file}\n${text}` : '';
  }));
  const changes = diff + news.join('');
  return {
    copy: basename(repo), branch, commit, changed: status.split('\n').filter(Boolean).slice(0, 200),
    changes: changes.length > MOST ? `${changes.slice(0, MOST)}\n… cut, ${changes.length} characters` : changes,
  };
}

export const devStatePlugin = (repo: string): Plugin => ({
  name: 'dev-state', apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/dev-state', (_req, res) => {
      devState(repo).then((state) => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(state));
      }, () => { res.statusCode = 500; res.end(); });
    });
  },
});
