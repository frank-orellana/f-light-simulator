// pnpm api-test:deploy: builds the API for Node and puts it on our test server (node/setup.sh sets that up too, the first time).
//   pnpm test-site deploy-api             the program; its database stays, with new migrations applied
//   pnpm test-site deploy-api --fresh     with an empty database, and no bug reports' files
//   pnpm test-site deploy-api --places    the world's airports too, when they changed (needs Geodata)
// The server is named in ~/.f-light/test-server.json (testMachine.ts). The API lets our test site in (TEST_SITE), and that file's `origins`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { help } from '../../../scripts/help.ts';
import { CURRENT } from '../src/stores/places.ts';
import { connection, run, testMachine } from './testMachine.ts';

help(import.meta.url);
const args = process.argv.slice(2), wrong = args.find((a) => a !== '--fresh' && a !== '--places');
if (wrong) throw new Error(`Not an option: ${wrong} (--fresh, --places)`);
process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const machine = testMachine(), { ssh, send } = connection(machine);

run(process.execPath, ['scripts/nodeBuild.ts']);
ssh('rm -rf ~/deploy && mkdir ~/deploy');
send('dist-node', 'deploy/app');
if (args.includes('--places')) {
  const places = 'data/test-server-places';
  console.log(run(process.execPath, ['scripts/loadPlaces.ts', '--folder', join(process.cwd(), places)]).trim());
  const version = (text: string) => (text ? (JSON.parse(text) as { version: string }).version : undefined);
  if (version(ssh(`sudo cat /srv/f-light/data/places/${CURRENT} 2>/dev/null || true`)) === version(readFileSync(join(places, CURRENT), 'utf8'))) console.log('The server has them.');
  else send(places, 'deploy/places');
}
console.log(ssh(`ALLOWED_ORIGINS='${machine.origins.join()}' bash -s ${args.includes('--fresh') ? 'fresh' : ''}`, { input: readFileSync('node/setup.sh', 'utf8') }).trim());
