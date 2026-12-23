import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const { version: release } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as { version: string };
const git = (args: string) => execSync(`git ${args}`, { cwd: repoRoot, encoding: 'utf8' }).trim();

// The version in reports, so a report says which code a device ran: the release, the commit,
// and with changes not committed, .dirty and a fingerprint of them. A build is stamped once;
// the dev server stamps each page as it loads (vite.config.ts, devVersion), so hot edits show too.
export function currentVersion() {
  try {
    if (!git('status --porcelain')) return `${release}+${git('rev-parse --short HEAD')}`;
    const changes = createHash('sha1').update(git('diff HEAD')).digest('hex').slice(0, 6);
    return `${release}+${git('rev-parse --short HEAD')}.dirty.${changes}`;
  } catch {
    return release; // no git: the release alone
  }
}
