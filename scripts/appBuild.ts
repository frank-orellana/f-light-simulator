// What the Android and the Windows app builds share (android.ts, apps/desktop/build.ts): the three apps there are, the
// servers each is made for, and the scenery packed with them.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DEV_FEATURES } from '../apps/web/devFeatures.ts';
import { tileAreas } from '../apps/web/ownTiles.ts';
import type { PlaceManifest } from '../apps/tools/geodata/src/place/manifest.ts';

const root = resolve(import.meta.dirname, '..');
/** The maps whose distant scenery the test app packs. */
const PACKED = ['kbos'];
const TEST_STORE = 'https://maps-test.frank-orellana.com', TEST_API = 'https://api-test.frank-orellana.com';
/** The players' store: none yet (docs/CONTENT_RELEASES.md, Maps for players). */
const PUBLIC_STORE = '';

/** dev: the code of now on this computer's own servers; test: what is on the Test store; '': the players' own. */
export type Build = 'dev' | 'test' | '';
export interface AppBuild {
  channel: Build;
  /** What it is called where it is installed. */
  name: string;
  /** This computer, for the dev app: http://<address>:5173. */
  computer: string;
  store: string;
  api: string;
  /** Developer features built in (apps/web/devFeatures.ts). */
  features: string;
}

/** The game's dev server on this computer, as the other devices on the network see it. */
function thisComputer(args: readonly string[]) {
  const given = args.find((a) => a.startsWith('--server='))?.slice('--server='.length);
  if (given) return new URL(given).origin;
  const addresses = Object.entries(networkInterfaces()).filter(([name]) => !/vethernet|wsl|docker|virtual|vpn|tailscale/i.test(name))
    .flatMap(([, all]) => all ?? []).filter((a) => a.family === 'IPv4' && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address));
  if (!addresses.length) throw new Error('This computer is on no network: give its address with --server=http://...:5173');
  return `http://${addresses[0].address}:5173`;
}

/** The app the options ask for: --dev, --test, or neither. */
export function appBuild(args: readonly string[] = process.argv): AppBuild {
  const channel: Build = args.includes('--dev') ? 'dev' : args.includes('--test') ? 'test' : '';
  const computer = channel === 'dev' ? thisComputer(args) : '';
  return {
    channel, computer, name: `f-light ${channel || 'simulator'}`,
    store: { dev: `${computer}/places-dev`, test: TEST_STORE, '': PUBLIC_STORE }[channel],
    api: { dev: `${computer}/api`, test: TEST_API, '': '' }[channel],
    // What the Test store has is all shown, released to players or not; and flights are recorded, for bug reports.
    features: { dev: Object.keys(DEV_FEATURES).join(), test: 'drafts,flight-log', '': '' }[channel],
  };
}

/** Says what is being built. */
export const announce = ({ channel, name, store }: AppBuild, system: string, version: string) =>
  console.log(`Building ${name} for ${system}, ${version}\n  maps: ${channel === 'test' ? `${store}, and Boston packed` : store || 'only what is packed'}`);

/**
 * The scenery packed into an app, by file name: Boston's in the test app, from Geodata's built places (F_LIGHT_PLACES names
 * another copy's); what is missing there, or in a format of before, is built first. areas: for vite.config.ts.
 */
export async function packedScenery(channel: Build): Promise<{ files: Map<string, Buffer>; areas: string }> {
  const files = new Map<string, Buffer>();
  if (channel !== 'test') return { files, areas: '{}' };
  const { flightTiles } = await import('../apps/tools/geodata/src/place/flightTiles.ts');
  const { getOrBakeWorldTile } = await import('../apps/tools/geodata/src/place/onDemandTiles.ts');
  const { LICENCE_TEXT } = await import('../apps/tools/geodata/src/place/osmLicence.ts');
  const { PLACES_DIR } = await import('../apps/tools/geodata/src/paths.ts');
  const { openIndex } = await import('../apps/tools/geodata/src/db.ts');
  const db = openIndex(), tilesFrom = process.env.F_LIGHT_APP_TILES; // another copy's, taken over first (app-updates)
  const sizes = new Map<string, number>(), missing: string[] = [];
  for (const slug of PACKED) {
    const manifest = JSON.parse(readFileSync(join(root, 'apps/web/public/places', slug, 'place.json'), 'utf8')) as PlaceManifest;
    // As a release to players, and the city's own 3D model with it.
    await Promise.all(flightTiles(manifest).map(async ({ kind, tile, name }) => {
      const newer = tilesFrom && join(tilesFrom, name), own = join(PLACES_DIR, 'tiles', name);
      if (newer && existsSync(newer)) {
        mkdirSync(dirname(own), { recursive: true });
        copyFileSync(newer, own);
      }
      const data = await getOrBakeWorldTile(db, kind, tile, PLACES_DIR);
      if (!data) return void missing.push(name);
      files.set(`tiles/${name}`, data);
      sizes.set(kind, (sizes.get(kind) ?? 0) + data.length);
    }));
  }
  if (missing.length) console.warn(`${missing.length} tiles are not there, or could not be built: ${missing.slice(0, 5).join(', ')}...`);
  console.log(`Packed scenery (${PACKED.join(', ')}): ${files.size} tiles; ` + [...sizes].map(([kind, n]) => `${kind} ${(n / 1048576).toFixed(1)} MB`).join(', '));
  const areas = JSON.stringify(tileAreas([...files.keys()].map((name) => name.slice('tiles/'.length))));
  files.set('tiles/LICENCE.txt', Buffer.from(LICENCE_TEXT));
  return { files, areas };
}

export function writeScenery(files: ReadonlyMap<string, Buffer>, dist: string) {
  for (const [name, data] of files) {
    const file = join(dist, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
}
