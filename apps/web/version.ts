import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const { version: release } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as { version: string };
const git = (args: string) => execSync(`git ${args}`, { cwd: repoRoot, encoding: 'utf8' }).trim();

// The version in reports, so a report says which code a device ran: the release, the build number, the commit,
// and with changes not committed, .dirty and a fingerprint of them: 0.2.0+2036.752fa451 (core version.ts reads it).
// The build number is how many commits main has up to this one, so the web and the apps count the same and a newer
// one is higher; two copies of the repo can share one only for commits not pushed yet. A build is stamped once;
// the dev server stamps each page as it loads (vite.config.ts, devVersion), so hot edits show too.
export function currentVersion() {
  try {
    const [shallow, commit] = git('rev-parse --is-shallow-repository --short HEAD').split('\n');
    // A copy without the whole history (a hosted build's) would count too few.
    const at = `${release}+${shallow === 'true' ? '' : `${git('rev-list --count HEAD')}.`}${commit}`;
    if (!git('status --porcelain')) return at;
    const changes = createHash('sha1').update(git('diff HEAD')).digest('hex').slice(0, 6);
    return `${at}.dirty.${changes}`;
  } catch {
    return release; // no git: the release alone
  }
}
