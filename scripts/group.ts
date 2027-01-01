// Commands that belong together, as one command with a first word: pnpm places build kbos, pnpm smoke android SERIAL.
// `pnpm places` alone says what it can do; `pnpm places build --help` says the options of one.
// To add one: a line below, its description in dev-dashboard.json (the dashboard) and docs/TOOLS.md. Not a new root script.
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

/** What it does, its file, and the folder it runs in (none: the repo's); words that go before the user's own. */
interface Command { does: string; file: string; in?: string; first?: string[] }
interface Group { [name: string]: Command }

const SERVER = 'apps/server', GEODATA = 'apps/tools/geodata', ASSETS = 'apps/tools/asset-pipeline';
const GROUPS: Record<string, Group> = {
  smoke: {
    preview: { does: 'the running preview and its API, in a browser: [port] [--browser firefox] [--headed]', file: 'apps/web/e2e/smoke.ts', first: ['--preview'] },
    android: { does: 'an installed Android app, on a device: SERIAL [--test | --dev]', file: 'apps/web/e2e/android.ts' },
    maps: { does: 'memory from map to map in one tab, on a phone or here: SERIAL | pc http://127.0.0.1:PORT (pnpm bench --serve) [--starts 12] [--fly 30] [--repeat preset | season | aircraft | menu | reset | away]', file: 'apps/web/e2e/mapMemory.ts' },
    desktop: { does: 'the desktop app: [executable [--test | --dev]] [--offline=kdca,lszh] [--shots=FOLDER]', file: 'apps/desktop/smoke.ts' },
    framed: { does: "the built game in a frame of another site's page: [--browser firefox] [--headed]", file: 'apps/web/e2e/framed.ts' },
  },
  desktop: {
    open: { does: 'builds the game and opens it in Electron: [--no-build] [--controllers]', file: 'apps/desktop/open.ts' },
    build: { does: 'the downloads for this system: as players get them, or on Windows [--test | --dev]; [--no-smoke]', file: 'apps/desktop/build.ts' },
  },
  places: {
    build: { does: 'a map from its settings: SLUG or airport code [--only=skyline] [--offline]', file: 'src/buildPlace.ts', in: GEODATA },
    rebuild: { does: 'many maps again: --outdated, --world, --sync', file: 'src/rebuildPlaces.ts', in: GEODATA },
    trial: { does: 'a change of maps or tiles, tried beside the live ones, then swapped in: [NAME start | build | tiles | serve | compare | swap | undo | drop]', file: 'src/trialPlaces.ts', in: GEODATA },
    'city-tiles': { does: 'the city tiles around maps', file: 'src/cityTiles.ts', in: GEODATA },
    'check-bridges': { does: 'faults under the bridges of built city tiles: [ICAO [km]]', file: 'src/checkBridges.ts', in: GEODATA },
    scan: { does: 'the laser scan against our tiles: at LAT,LON [--radius 60] [--along DEGREES], or a city\'s worst faults: rank CITY [--top 40] [--box south,west,north,east]', file: 'src/scanPlaces.ts', in: GEODATA },
    'check-seams': { does: "steps between the chunks of built maps' own ground: [SLUG ...]", file: 'src/checkSeams.ts', in: GEODATA },
    'match-photos': { does: "gives one flight's photo another's colours, in numbers: FIRST SECOND --box south,north,west,east", file: 'src/matchPhotos.ts', in: GEODATA },
    streets: { does: 'the streets of all built maps and world tiles again, the rest as it is: [--check] [--offline]', file: 'src/remakeStreets.ts', in: GEODATA },
    trees: { does: 'counts the trees on streets and buildings: [SLUG ...] [--reach=km]', file: 'src/measureTrees.ts', in: GEODATA },
    drafts: { does: 'the built maps to the Test store, for test builds only: [SLUG ...] (none: every map that has a draft)', file: 'src/draftMaps.ts', in: GEODATA },
    bundle: { does: 'what a build packs, and its size: --target android [--dist FOLDER]', file: 'scripts/places-bundle.ts' },
    load: { does: "the world's airports to where the API searches them: [--env staging] [--folder DIR]", file: 'scripts/loadPlaces.ts', in: SERVER },
  },
  controllers: {
    checks: { does: 'what is left to check on real controllers: [--system firefox-windows] [--json]', file: 'apps/server/scripts/controllerChecks.ts' },
    export: { does: 'the local controller database into the game, to ship it', file: 'scripts/exportControllers.ts', in: SERVER },
    defaults: { does: 'the list of what every input starts as, in docs/CONTROLLER_DB.md', file: 'scripts/controller-defaults.ts' },
    'sdl-names': { does: "controller names from SDL's database: [COMMIT]", file: 'scripts/import-sdl-names.ts' },
    facts: { does: 'types, makers and what browsers remap, from free lists: [--from DIR]', file: 'scripts/import-controller-facts.ts' },
    virtual: { does: 'plays the controller screens with the Pico plugged in: [guided unplug ...] [--browser firefox]', file: 'apps/tools/virtual-controller/src/play.ts' },
  },
  'test-site': {
    checkpoint: { does: 'all of it for testers: API, game, drafts of the maps, flights on the site, four apps: [--yes] [--maps=kbos] [--fly=kbos] [--no-apps]', file: 'scripts/checkpoint.ts' },
    fly: { does: 'flies maps on the test site, with pictures: SLUG ... [--site URL] [--out FOLDER]', file: 'apps/web/e2e/flySite.ts' },
    'deploy-api': { does: 'the API to our test server: [--fresh] [--places]', file: 'apps/server/scripts/nodeDeploy.ts' },
    'deploy-web': { does: 'the landing page and the web game: [--dry-run] [--yes] [--host=NAME]', file: 'scripts/webTestDeploy.ts' },
    backup: { does: "the test server's database to this computer", file: 'apps/server/scripts/testDatabase.ts', first: ['backup'] },
    restore: { does: 'a backup back to the test server: FILE; asks first', file: 'apps/server/scripts/testDatabase.ts', first: ['restore'] },
  },
  assets: {
    ground: { does: "the ground's close-up detail picture", file: 'models/ground.ts', in: ASSETS },
    'leaf-atlas': { does: 'cleans a leaf picture, or packs four: OUT.png IN.png ...', file: 'models/leafAtlas.ts', in: ASSETS },
    'broadleaf-atlas': { does: 'the broadleaf leaf and bark pictures: [OUT_DIR]', file: 'models/broadleafAtlas.ts', in: ASSETS },
    'needle-atlas': { does: "the conifers' needle branches: [OUT.png]", file: 'models/needleAtlas.ts', in: ASSETS },
    'willow-atlas': { does: "the weeping willow's hanging strips: [OUT.png]", file: 'models/willowAtlas.ts', in: ASSETS },
  },
};
/** What a group does when its first word is no command: pnpm desktop --no-build. */
const USUAL: Record<string, string> = { desktop: 'open' };

const [group, ...words] = process.argv.slice(2).filter((word) => word !== '--');
const commands = GROUPS[group], usual = USUAL[group];
const named = Object.hasOwn(commands, words[0] ?? '');
const asked = words[0] === '--help' || words[0] === '-h';
if (asked || (!named && (!usual || (words[0] && !words[0].startsWith('-'))))) {
  const wide = Math.max(...Object.keys(commands).map((name) => name.length));
  if (words[0] && !asked) console.error(`pnpm ${group} has no "${words[0]}".`);
  console.log([...Object.entries(commands).map(([name, { does }]) => `pnpm ${group} ${name.padEnd(wide)}  ${does}`),
    ...(usual ? [`Without a word: ${usual}.`] : []), `Options of one: pnpm ${group} ${Object.keys(commands)[0]} --help`].join('\n'));
  process.exit(asked || !words[0] ? 0 : 1);
}
const command = commands[named ? words[0] : usual], root = resolve(import.meta.dirname, '..'), folder = join(root, command.in ?? '');
const { status, error } = spawnSync(process.execPath, [join(folder, command.file), ...(command.first ?? []), ...words.slice(named ? 1 : 0)], { cwd: folder, stdio: 'inherit' });
if (error) throw error;
process.exit(status ?? 1);
