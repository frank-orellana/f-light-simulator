// What the Android and the Windows app builds share (android.ts, apps/desktop/build.ts): the three apps there are, the
// servers each is made for, and the scenery packed with them.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DEV_FEATURES } from '../apps/web/devFeatures.ts';
import { tileAreas } from '../apps/web/ownTiles.ts';
import { GAME_NAME, GAME_SHORT } from '../packages/core/src/gameName.ts';
import { TEST_API, TEST_FEATURES, TEST_STORE } from '../apps/web/testServers.ts';
import type { FlightTile } from '../apps/tools/geodata/src/place/flightTiles.ts';
import type { PlaceManifest } from '../apps/tools/geodata/src/place/manifest.ts';

const root = resolve(import.meta.dirname, '..');
/** The maps whose distant scenery the test app packs. */
const PACKED = ['kbos'];
/** The players' store: none yet (docs/CONTENT_RELEASES.md, Maps for players). */
const PUBLIC_STORE = '';

/** dev: the code of now on this computer's own servers; test: what is on the Test store; '': the players' own. */
export type Build = 'dev' | 'test' | '';
export interface AppBuild {
  channel: Build;
  /** What it is called where it is installed. */
  name: string;
  /** This computer's addresses, for the dev app, the best first: http://<address>:5173. store and api are the first's. */
  computers: string[];
  store: string;
  api: string;
  /** Developer features built in (apps/web/devFeatures.ts). */
  features: string;
}

/** This computer's addresses, the best first; not in the repo, which is public (docs/TOOLS.md, This computer's addresses). */
const ADDRESSES = join(homedir(), '.f-light', 'addresses.json');
const isWifi = (name: string) => /wi-?fi|wlan|wireless/i.test(name);

/** Those written down, or else those it has now, by cable before Wi-Fi. */
export function computerAddresses(file = ADDRESSES, interfaces = networkInterfaces()): string[] {
  if (existsSync(file)) {
    const list = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (!Array.isArray(list) || !list.length || !list.every((a) => typeof a === 'string' && URL.canParse(`http://${a}:1`) && new URL(`http://${a}:1`).hostname === a)) {
      throw new Error(`${file} must be a list of addresses, such as ["192.168.0.10", "192.168.0.11"]`);
    }
    return list as string[];
  }
  return Object.entries(interfaces).filter(([name]) => !/vethernet|wsl|docker|virtual|vpn|tailscale/i.test(name))
    .sort(([a], [b]) => Number(isWifi(a)) - Number(isWifi(b)))
    .flatMap(([, all]) => all ?? []).filter((a) => a.family === 'IPv4' && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))
    .map((a) => a.address);
}

/** The game's dev server on this computer, as the other devices on the network see it. */
function thisComputer(args: readonly string[]): string[] {
  const given = args.find((a) => a.startsWith('--server='))?.slice('--server='.length);
  if (given) return [new URL(given).origin];
  const addresses = computerAddresses();
  if (!addresses.length) throw new Error('This computer is on no network: give its address with --server=http://...:5173');
  return addresses.map((address) => `http://${address}:5173`);
}
/** The servers behind one of its addresses. */
export const serversAt = (computer: string) => ({ api: `${computer}/api`, places: `${computer}/places-dev` });

/** The app the options ask for: --dev, --test, or neither. Any other word is refused: it would build the players' app, unasked. */
export function appBuild(args: readonly string[] = process.argv.slice(2)): AppBuild {
  const wrong = args.find((arg) => !/^--(dev|test|no-smoke|server=.+)?$/.test(arg));
  if (wrong) throw new Error(`${wrong}? The app is --test, --dev, or neither (the players').`);
  const channel: Build = args.includes('--dev') ? 'dev' : args.includes('--test') ? 'test' : '';
  const computers = channel === 'dev' ? thisComputer(args) : [], dev = serversAt(computers[0] ?? '');
  return {
    channel, computers, name: channel ? `${GAME_SHORT} ${channel}` : GAME_NAME,
    store: { dev: dev.places, test: TEST_STORE, '': PUBLIC_STORE }[channel],
    api: { dev: dev.api, test: TEST_API, '': '' }[channel],
    features: { dev: Object.keys(DEV_FEATURES).join(), test: TEST_FEATURES, '': '' }[channel],
  };
}

/** Says what is being built. */
export const announce = ({ channel, name, store, computers }: AppBuild, system: string, version: string) =>
  console.log(`Building ${name} for ${system}, ${version}\n  maps: ${channel === 'test' ? `${store}, and Boston packed` : store || 'only what is packed'}${computers.length > 1 ? `\n  or, when that does not answer: ${computers.slice(1).join(', ')}` : ''}`);

/**
 * A map's tiles, by name, and the names of those that are not there; why: it has a photo that must not go to players
 * (UnfitPhoto), so none of it is packed. Every tile is asked for all the same: the next build has them at once.
 */
export async function mapScenery(tiles: readonly FlightTile[], tileOf: (tile: FlightTile) => Promise<Buffer | null>): Promise<{ files: Map<string, Buffer>; missing: string[]; why?: string }> {
  const { UnfitPhoto } = await import('../apps/tools/geodata/src/place/onDemandTiles.ts');
  const files = new Map<string, Buffer>(), missing: string[] = [];
  let why: string | undefined;
  await Promise.all(tiles.map(async (tile) => {
    try {
      const data = await tileOf(tile);
      if (data) files.set(tile.name, data); else missing.push(tile.name);
    } catch (e) {
      if (!(e instanceof UnfitPhoto)) throw e;
      why ??= e.why;
    }
  }));
  return why ? { files: new Map(), missing: [], why } : { files, missing };
}

/**
 * The scenery packed into an app, by file name: Boston's in the test app, from Geodata's built places (F_LIGHT_PLACES names
 * another copy's); what is missing there, or in a format of before, is built first. areas: for vite.config.ts. left: what to
 * say at the end of the build of a map that is not packed, whose scenery the app then gets from the Test store.
 */
export async function packedScenery(channel: Build): Promise<{ files: Map<string, Buffer>; areas: string; left: string[] }> {
  const files = new Map<string, Buffer>();
  if (channel !== 'test') return { files, areas: '{}', left: [] };
  const { flightTiles } = await import('../apps/tools/geodata/src/place/flightTiles.ts');
  const { tileToRelease } = await import('../apps/tools/geodata/src/place/onDemandTiles.ts');
  const { LICENCE_TEXT } = await import('../apps/tools/geodata/src/place/osmLicence.ts');
  const { PLACES_DIR } = await import('../apps/tools/geodata/src/paths.ts');
  const { openIndex } = await import('../apps/tools/geodata/src/db.ts');
  const db = openIndex(), tilesFrom = process.env.F_LIGHT_APP_TILES; // another copy's, taken over first (app-updates)
  const sizes = new Map<string, number>(), missing: string[] = [], left: string[] = [];
  for (const slug of PACKED) {
    const manifest = JSON.parse(readFileSync(join(root, 'apps/web/public/places', slug, 'place.json'), 'utf8')) as PlaceManifest;
    // As a release to players, and the city's own 3D model with it.
    const map = await mapScenery(flightTiles(manifest), ({ kind, tile, name }) => {
      const newer = tilesFrom && join(tilesFrom, name), own = join(PLACES_DIR, 'tiles', name);
      if (newer && existsSync(newer)) {
        mkdirSync(dirname(own), { recursive: true });
        copyFileSync(newer, own);
      }
      return tileToRelease(db, kind, tile, PLACES_DIR);
    });
    missing.push(...map.missing);
    if (map.why) left.push(`${manifest.name} is not packed: ${map.why}. The app gets its scenery from the Test store, so it has none without a connection. Build again later to pack it.`);
    for (const [name, data] of map.files) {
      const kind = name.split('/')[0];
      files.set(`tiles/${name}`, data);
      sizes.set(kind, (sizes.get(kind) ?? 0) + data.length);
    }
  }
  for (const said of left) console.warn(said);
  if (missing.length) console.warn(`${missing.length} tiles are not there, or could not be built: ${missing.slice(0, 5).join(', ')}...`);
  console.log(`Packed scenery (${PACKED.join(', ')}): ${files.size} tiles; ` + [...sizes].map(([kind, n]) => `${kind} ${(n / 1048576).toFixed(1)} MB`).join(', '));
  const areas = JSON.stringify(tileAreas([...files.keys()].map((name) => name.slice('tiles/'.length))));
  files.set('tiles/LICENCE.txt', Buffer.from(LICENCE_TEXT));
  return { files, areas, left };
}

export function writeScenery(files: ReadonlyMap<string, Buffer>, dist: string) {
  for (const [name, data] of files) {
    const file = join(dist, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
}
