// The bug reports sent from inside the game: lists the open ones and copies each into a folder, with its picture, log and flight.
//   pnpm bug-reports                         this computer's API (pnpm dev)
//   pnpm bug-reports 1226-K7FQ2              one report in full (the letters alone will do)
//   pnpm bug-reports done K7FQ2 --note "fixed in 1a2b3c4"
//   pnpm bug-reports reopen K7FQ2            open again
//   pnpm bug-reports delete K7FQ2            the report and its files, on the API
//   --all                             the done ones too
//   --from test                       our test server; or any name in ~/.f-light/bug-servers.json: { "test": { "url": "https://...", "token": "its ADMIN_TOKEN" } }
// The folder: bug-reports in D:\dev\flight-simulator where there is one, else ~/.f-light-sim/bug-reports; F_LIGHT_BUGS_DIR overrides it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { bugFileName, type KeptBug } from '@f-light/core/bugReport';
import { readDevToken } from '../../../scripts/devAdminToken.ts';
import { help } from '../../../scripts/help.ts';

help(import.meta.url);
const { values: args, positionals } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'), allowPositionals: true,
  options: { all: { type: 'boolean' }, from: { type: 'string', default: 'local' }, note: { type: 'string' } },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function serverOf(name: string): { url: string; token?: string } {
  // The local server's own token, made by pnpm dev (scripts/devAdminToken.ts).
  if (name === 'local') return { url: `http://127.0.0.1:${process.env.API_PORT ?? 8787}`, token: readDevToken() };
  const file = join(homedir(), '.f-light', 'bug-servers.json');
  const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Record<string, { url: string; token?: string }> : {};
  return known[name] ?? fail(`${file} names no "${name}": { "${name}": { "url": "https://...", "token": "its ADMIN_TOKEN" } }`);
}
const { url, token } = serverOf(args.from);

async function api(path: string, init: { method?: string; body?: string } = {}): Promise<Response> {
  const res = await fetch(`${url}/v1/bugs${path}`, { ...init, headers: token ? { authorization: `Bearer ${token}` } : {} })
    .catch(() => fail(`No API answers at ${url}${args.from === 'local' ? ': run pnpm dev' : ''}`));
  if (res.status === 403) fail(`${url} does not let you read its reports: ${token ? 'the token is not its ADMIN_TOKEN' : 'a token is needed'}`);
  if (res.status === 404 && path.startsWith('?')) fail(`The API at ${url} is from before bug reports: restart it from an up-to-date copy.`);
  if (!res.ok) fail(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`);
  return res;
}

const shared = 'D:/dev/flight-simulator';
const base = process.env.F_LIGHT_BUGS_DIR ?? join(existsSync(shared) ? shared : join(homedir(), '.f-light-sim'), 'bug-reports');
const folderOf = (bug: KeptBug) => join(base, args.from, bug.report.id);

const time = (ms: number) => new Date(ms).toLocaleString('sv');
const firstLine = (text: string) => text.trim().split('\n')[0] || '(no description)';

/** The report for people to read; the values that are lists or objects as JSON. */
function readable({ report: r, receivedAt, status, note, files }: KeptBug): string {
  const section = ([name, value]: [string, unknown]) => (value && typeof value === 'object' && !Array.isArray(value)
    ? `\n## ${name}\n${Object.entries(value).map(([k, v]) => `- ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n')}`
    : `\n## ${name}\n${typeof value === 'string' ? value : JSON.stringify(value)}`);
  return `# ${r.id}: ${firstLine(r.description)}

${r.description.trim()}

- ${r.kind}, ${status}${note && `: ${note}`}
- Seen ${time(r.at)}, received ${time(receivedAt)}
- Build ${r.appVersion} (${r.stage}${r.runtime ? `, ${r.runtime}` : ''}), ${r.browser}
- Files: ${files.map((f) => bugFileName(f.name, f.type)).join(', ') || 'none'}
${Object.entries(r.info).map(section).join('\n')}
`;
}

/** Copies what is not there yet; the text again, as its status changes. */
async function copy(bug: KeptBug): Promise<string> {
  const folder = folderOf(bug);
  mkdirSync(folder, { recursive: true });
  await Promise.all(bug.files.map(async ({ name, type }) => {
    const path = join(folder, bugFileName(name, type));
    if (!existsSync(path)) writeFileSync(path, new Uint8Array(await (await api(`/${bug.report.id}/${name}`)).arrayBuffer()));
  }));
  writeFileSync(join(folder, 'report.md'), readable(bug));
  writeFileSync(join(folder, 'report.json'), `${JSON.stringify(bug, null, 1)}\n`);
  return folder;
}

const list = async (all?: boolean) => ((await (await api(all ? '?' : '?status=open')).json()) as { bugs: KeptBug[] }).bugs;
async function find(id = fail('Which report? pnpm bug-reports lists them')): Promise<KeptBug> {
  const found = (await list(true)).filter((b) => b.report.id.endsWith(id.toUpperCase()));
  return found.length === 1 ? found[0] : fail(found.length ? `More than one report ends with ${id}` : `No report ${id} at ${url}`);
}

const [what, id] = positionals;
if (what === 'done' || what === 'reopen') {
  const { report } = await find(id);
  await api(`/${report.id}`, { method: 'PATCH', body: JSON.stringify({ status: what === 'done' ? 'done' : 'open', note: args.note }) });
  await copy(await find(report.id));
  console.log(`${report.id} is ${what === 'done' ? 'done' : 'open again'}: ${firstLine(report.description)}`);
} else if (what === 'delete') {
  const { report } = await find(id);
  await api(`/${report.id}`, { method: 'DELETE' });
  console.log(`${report.id} is deleted there; a copy in ${base} stays.`);
} else if (what) {
  const bug = await find(what);
  console.log(`${readable(bug)}\nIn ${await copy(bug)}`);
} else {
  const bugs = await list(args.all);
  for (const bug of bugs) {
    const { report: r, status, note } = bug;
    console.log(`${r.id}  ${time(r.at)}  ${args.all ? `${status}  ` : ''}${r.kind}  ${r.appVersion} ${r.stage}, ${r.browser}\n  ${firstLine(r.description)}${note && `\n  Note: ${note}`}\n  ${await copy(bug)}`);
  }
  console.log(bugs.length ? `\n${bugs.length} ${args.all ? 'in all' : 'open'}` : `No ${args.all ? '' : 'open '}reports at ${url}`);
}
