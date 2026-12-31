// What pnpm test-site deploy-web (webTestDeploy.ts) publishes: a Worker that has files and no code. At / the landing page
// (apps/landing), at /play/ the game. And what must hold for them.
// Cloudflare's limits, and what it does with _headers and missing files: developers.cloudflare.com/workers/static-assets.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { headersFile, hostedHeaders } from '../apps/web/securityHeaders.ts';
import { TEST_API, TEST_STORE } from '../apps/web/testServers.ts';

export const WORKER = 'f-light-web-test';
/** Where the game is, below the landing page. */
export const GAME = 'play';
/** Of the free plan; a paid one takes 100,000 files. */
const MAX_FILES = 20_000, MAX_BYTES = 25 * 2 ** 20, MAX_RULES = 100, MAX_LINE = 2000;

/** The site's host name if it can be one: a name alone, and not the API's or the map store's, which a deploy would take over. */
export function siteName(name: string): string {
  if (!/^(?=.{4,253}$)[a-z\d]([a-z\d-]*[a-z\d])?(\.[a-z\d]([a-z\d-]*[a-z\d])?)+$/.test(name)) throw new Error(`Not a host name, such as play.example.com: "${name}"`);
  if ([TEST_API, TEST_STORE].some((url) => new URL(url).hostname === name)) throw new Error(`${name} is already the test API's or the test map store's: the site needs a name of its own`);
  return name;
}

/** wrangler's configuration. The custom domain brings the DNS record and the certificate; a missing file is a 404, never index.html (Babylon would read it as shader code). */
export const workerConfig = (host: string, directory: string) => ({
  name: WORKER,
  compatibility_date: '2026-12-01',
  // Only at its own name: the API refuses these other addresses.
  workers_dev: false,
  preview_urls: false,
  routes: [{ pattern: host, custom_domain: true }],
  assets: { directory, not_found_handling: 'none' },
});

/**
 * How long a browser keeps the game's files that are named after their content. Cloudflare sends a path's headers with
 * its 404 too: a file that was asked for while a new version was still reaching Cloudflare's servers is missing for this long. So a day, not a year.
 */
const HASHED = 'Cache-Control: public, max-age=86400';
/**
 * The site's _headers: the hosted game's security headers for the landing page too, and not for search engines.
 * page/ is the landing page's folder of files with a hash in their name.
 * All other files (the pages, version.json, models/, trees/, places/, tiles/, ground/, icons) keep their name when they change:
 * Cloudflare has browsers ask each time whether they did (max-age=0 with an ETag), and answers 304 when not.
 */
export const siteHeaders = (api = TEST_API, store = TEST_STORE) => `${headersFile([...hostedHeaders(api, store), ['X-Robots-Tag', 'noindex']])}\
/page/*
  ${HASHED}
/${GAME}/assets/*
  ${HASHED}
/${GAME}/content/*
  ${HASHED}
/${GAME}/content/index.json
  ! Cache-Control
  Cache-Control: public, max-age=0, must-revalidate
`;

/** Puts the landing page and _headers round the game, which is built in the site's folder already. `landing` writes its files into that folder. */
export function finishSite(site: string, landing: (folder: string) => void, headers = siteHeaders()): void {
  landing(site);
  writeFileSync(join(site, '_headers'), headers);
}

export interface SiteFile { path: string; bytes: number }
export function siteFiles(folder: string): SiteFile[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => {
    const file = join(entry.parentPath, entry.name);
    return { path: relative(folder, file).replaceAll('\\', '/'), bytes: statSync(file).size };
  });
}

/** What Cloudflare would refuse or leave out, and what the site cannot do without; none: it can go. */
export function siteProblems(files: readonly SiteFile[], headers: string): string[] {
  const has = (path: string) => files.some((file) => file.path === path);
  const lines = headers.split('\n');
  return [
    ...['index.html', '_headers', ...['index.html', 'version.json', 'content/index.json'].map((path) => `${GAME}/${path}`)].filter((path) => !has(path)).map((path) => `${path} is missing`),
    ...(files.length > MAX_FILES ? [`${files.length} files: Cloudflare takes ${MAX_FILES}`] : []),
    ...files.filter(({ bytes }) => bytes > MAX_BYTES).map(({ path, bytes }) => `${path} is ${(bytes / 2 ** 20).toFixed(1)} MiB: Cloudflare takes 25`),
    ...(lines.filter((line) => /^\S/.test(line)).length > MAX_RULES ? [`_headers has more than ${MAX_RULES} rules`] : []),
    ...lines.filter((line) => line.length > MAX_LINE).map((line) => `_headers has a line over ${MAX_LINE} characters: ${line.trim().slice(0, 40)}…`),
  ];
}

/** The folder's problems, and what it holds in one line. */
export function checkSite(folder: string): { problems: string[]; summary: string } {
  const files = siteFiles(folder), largest = files.reduce((a, b) => (b.bytes > a.bytes ? b : a), { path: 'none', bytes: 0 });
  const mb = (bytes: number) => (bytes / 1e6).toFixed(1);
  return {
    problems: siteProblems(files, readFileSync(join(folder, '_headers'), 'utf8')),
    summary: `${files.length} files, ${mb(files.reduce((sum, { bytes }) => sum + bytes, 0))} MB, the largest ${largest.path} (${mb(largest.bytes)} MB)`,
  };
}

/** What wrangler's login must allow: the Worker with its files, its custom domain, and finding the domain's zone. */
export const LOGIN_SCOPES = ['account:read', 'user:read', 'workers:write', 'workers_scripts:write', 'workers_routes:write', 'zone:read'];
export const LOGIN = `pnpm --filter @f-light/server exec wrangler login --scopes ${LOGIN_SCOPES.join(' ')}`;

/** Why wrangler could not publish, from what `wrangler whoami --json` printed (nothing when it failed); undefined: it can. */
export function loginProblem(whoami: string, account: string | undefined): string | undefined {
  let me: { loggedIn?: boolean; authType?: string; accounts?: { id: string }[]; tokenPermissions?: string[] } = {};
  try { me = JSON.parse(whoami) as typeof me; } catch { /* no login */ }
  if (!me.loggedIn) return `log in to Cloudflare:\n  ${LOGIN}`;
  // What an API token (CLOUDFLARE_API_TOKEN) may do, wrangler cannot tell.
  const missing = me.authType === 'OAuth Token' ? LOGIN_SCOPES.filter((scope) => !me.tokenPermissions?.includes(scope)) : [];
  if (missing.length) return `the Cloudflare login may not ${missing.join(', ')}. Log in again:\n  ${LOGIN}`;
  if (!account && (me.accounts?.length ?? 0) > 1) return 'the login has several Cloudflare accounts: set CLOUDFLARE_ACCOUNT_ID to the one that has the domain (its id: wrangler whoami)';
  return undefined;
}
