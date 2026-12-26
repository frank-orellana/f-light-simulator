// pnpm api-test:deploy: builds the API for Node and puts it on our test server (node/setup.sh sets that up too, the first time).
//   pnpm api-test:deploy             the program; its database stays, with new migrations applied
//   pnpm api-test:deploy --fresh     with an empty database, and no bug reports' files
//   pnpm api-test:deploy --places    the world's airports too, when they changed (needs Geodata)
// The server is named in ~/.f-light/test-server.json: { "host": "user@address", "key": "path of the SSH key", "origins": "https://..." }.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { help } from '../../../scripts/help.ts';
import { CURRENT } from '../src/stores/places.ts';

help(import.meta.url);
const args = process.argv.slice(2), wrong = args.find((a) => a !== '--fresh' && a !== '--places');
if (wrong) throw new Error(`Not an option: ${wrong} (--fresh, --places)`);
process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const file = join(homedir(), '.f-light', 'test-server.json');
if (!existsSync(file)) throw new Error(`${file} is missing: it names the server (see the top of scripts/nodeDeploy.ts)`);
const { host, key, origins = '' } = JSON.parse(readFileSync(file, 'utf8')) as { host: string; key: string; origins?: string };
if (/[^\w:/.,*-]/.test(origins)) throw new Error('origins: addresses with commas between them');
const login = ['-i', key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15'];

function run(program: string, what: string[], input?: string): string {
  const { status, stdout, error } = spawnSync(program, what, { encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'] });
  if (status !== 0) throw error ?? new Error(`${program} failed:\n${stdout}`);
  return stdout;
}
const ssh = (command: string, input?: string) => run('ssh', [...login, host, command], input);

run(process.execPath, ['scripts/nodeBuild.ts']);
ssh('rm -rf ~/deploy && mkdir ~/deploy');
run('scp', [...login, '-Cqr', 'dist-node', `${host}:deploy/app`]);
if (args.includes('--places')) {
  const places = 'data/test-server-places';
  console.log(run(process.execPath, ['scripts/loadPlaces.ts', '--folder', join(process.cwd(), places)]).trim());
  const version = (text: string) => (text ? (JSON.parse(text) as { version: string }).version : undefined);
  if (version(ssh(`sudo cat /srv/f-light/data/places/${CURRENT} 2>/dev/null || true`)) === version(readFileSync(join(places, CURRENT), 'utf8'))) console.log('The server has them.');
  else run('scp', [...login, '-Cqr', places, `${host}:deploy/places`]);
}
console.log(ssh(`ALLOWED_ORIGINS='${origins}' bash -s ${args.includes('--fresh') ? 'fresh' : ''}`, readFileSync('node/setup.sh', 'utf8')).trim());
