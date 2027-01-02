// pnpm web-test:deploy: publishes our test site: the landing page (apps/landing) at /, and at /play/ the web game built for the
// test servers (vite mode "test": drafts shown, tag web-test). A Cloudflare Worker with files only; the DNS record and the certificate come with it.
//   pnpm test-site deploy-web                 publishes; in a terminal, where wrangler asks before it takes a name that is in use
//   pnpm test-site deploy-web --dry-run       all but publishing, and says what publishing still needs, such as the login
//   pnpm test-site deploy-web --host=NAME     at another name than TEST_SITE (apps/web/testServers.ts); the API must let it in ("origins", apps/server/scripts/testMachine.ts)
//   pnpm test-site deploy-web --yes           not in a terminal (an agent): the name is free, or already this site's
// First time, sign-in, going back: apps/server/README.md, The test site.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { buildLanding } from '../apps/landing/build.ts';
import { CONTACT, contactProblem } from '../apps/landing/contact.ts';
import { TEST_API, TEST_FEATURES, TEST_SITE, TEST_STORE } from '../apps/web/testServers.ts';
import { currentVersion } from '../apps/web/version.ts';
import { buildLabel } from '../packages/core/src/version.ts';
import { help } from './help.ts';
import { checkSite, finishSite, GAME, loginProblem, siteName, workerConfig } from './webTestSite.ts';

help(import.meta.url);
const args = process.argv.slice(2), wrong = args.find((a) => !/^--(dry-run|yes|host=.+)$/.test(a));
if (wrong) stop(`Not an option: ${wrong} (--dry-run, --host=NAME, --yes)`);
const dryRun = args.includes('--dry-run');

const root = resolve(import.meta.dirname, '..'), folder = join(root, '.cache/web-test'), site = join(folder, 'site');
const config = join(folder, 'wrangler.json');
/**
 * What a first visit downloads, from Play until it flies at Marshfield, the map the game starts with: 19.0 MB on a computer, 18.9 at a
 * phone's size (2026-12-30, this site in wrangler dev; 2 MB of it before the menu shows). Testers' own: pnpm stats, menu and map added.
 */
const FIRST_DOWNLOAD_MB = 19;

function stop(why: string): never {
  console.error(why);
  process.exit(1);
}
/** Publishing stops here; a dry run says so at its end. */
const missing: string[] = [];
const must = (why: string) => (dryRun ? void missing.push(why) : stop(`Not published: ${why}`));
const node = (program: string, what: string[], cwd = root, env: NodeJS.ProcessEnv = {}) =>
  spawnSync(process.execPath, [join(root, program), ...what], { cwd, env: { ...process.env, ...env }, stdio: 'inherit' }).status === 0;
const WRANGLER = 'apps/server/node_modules/wrangler/bin/wrangler.js';

const host = siteName(args.find((a) => a.startsWith('--host='))?.slice('--host='.length) ?? new URL(TEST_SITE).hostname);
const origin = `https://${host}`, version = currentVersion();
// A dry run stops too: the landing page is not made without it.
const noContact = contactProblem(CONTACT);
if (noContact) stop(`Not published: ${noContact}`);
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });

if (!/\+\d+\.[^.]+$/.test(version)) must(`commit your changes first, in a copy with its whole history: the site says which build it is, and this one is ${version}`);
const lets = await fetch(`${TEST_API}/v1/health`, { headers: { Origin: origin }, signal: AbortSignal.timeout(15_000) })
  .then((res) => res.headers.get('access-control-allow-origin') === origin, () => false);
if (!lets) must(`${TEST_API} does not let ${origin} in yet: pnpm test-site deploy-api`);
const login = loginProblem(spawnSync(process.execPath, [join(root, WRANGLER), 'whoami', '--json'], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).stdout, process.env.CLOUDFLARE_ACCOUNT_ID);
if (login) must(login);
if (!dryRun && !process.stdout.isTTY && !args.includes('--yes')) {
  stop(`Not published: run it in a terminal. Elsewhere wrangler takes ${host} over without asking, even if something else uses it. Sure that it is free or this site's: --yes`);
}

console.log(`Building ${version} for ${origin}`);
const built = node('apps/web/node_modules/vite/bin/vite.js', ['build', '--mode', 'test', '--outDir', join(site, GAME), '--emptyOutDir', '--logLevel', 'warn'],
  join(root, 'apps/web'), { VITE_API_URL: TEST_API, VITE_PLACES_BASE_URL: TEST_STORE });
if (!built || !node('apps/tools/asset-pipeline/brand/check.ts', [])) stop('Not published: the build failed.');
finishSite(site, (folder) => buildLanding(folder, { build: buildLabel(version), date: new Date(), contact: CONTACT, firstDownloadMB: FIRST_DOWNLOAD_MB, vr: TEST_FEATURES.split(',').includes('vr') }));
const { problems, summary } = checkSite(site);
if (problems.length) stop(`Not published:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
console.log(summary);

writeFileSync(config, JSON.stringify(workerConfig(host, './site'), null, 2));
if (!node(WRANGLER, ['deploy', '--config', config, ...(dryRun ? ['--dry-run'] : [])], folder)) stop('wrangler failed: see above.');
if (dryRun) {
  console.log(`\nNothing was published. To look at it: pnpm --filter @f-light/server exec wrangler dev --config ${config.replaceAll('\\', '/')} --port 5310`);
  console.log(missing.length ? `Before publishing:\n${missing.map((why) => `  - ${why}`).join('\n')}` : 'Ready to publish.');
  process.exit();
}

/** The build the site says it is; undefined while its name or its certificate is not there yet. */
const published = () => fetch(`${origin}/${GAME}/version.json`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  .then(async (res) => (res.ok ? (await res.json() as { version: string }).version : undefined), () => undefined);
const { version: made } = JSON.parse(readFileSync(join(site, GAME, 'version.json'), 'utf8')) as { version: string };
for (let tries = 0; tries < 18; tries++) {
  await wait(10_000);
  if (await published() === made) { console.log(`${origin} has build ${made}.`); process.exit(); }
}
console.log(`Published ${made}, but ${origin} does not show it yet. A new name and its certificate can take some minutes.`);
