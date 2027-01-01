// Global coarse world tile baker CLI:
//   pnpm --filter geodata world-global 3 --out=../../web/public/tiles   (~1.5-2 MB bundled offline globe)
//   pnpm --filter geodata world-global 6                              (~75-115 MB server/CDN z6 globe in data/places/tiles)
//   pnpm --filter geodata world-global 3,6 --terrain-only --force
import { join } from 'node:path';
import { ensureSourcesSeeded, openIndex } from './db.ts';
import { DEFAULT_SOURCES } from './defaultSources.ts';
import { PLACES_DIR } from './paths.ts';
import { network } from './place/tiles.ts';
import { bakeGlobalZooms } from './place/worldGlobal.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const zoomSpec = args.find((a) => !a.startsWith('--'));
if (!zoomSpec) {
  console.error('usage: world-global <z | z1,z2 | zmin-zmax> [--out=dir] [--terrain-only] [--imagery-only] [--px=512] [--quality=75] [--offline] [--no-cache] [--force]');
  process.exit(1);
}

const zooms: number[] = [];
for (const part of zoomSpec.split(',')) {
  if (part.includes('-')) {
    const [a, b] = part.split('-').map(Number);
    for (let z = a; z <= b; z++) zooms.push(z);
  } else {
    zooms.push(Number(part));
  }
}
if (!zooms.length || zooms.some((z) => !Number.isInteger(z) || z < 0 || z > 8)) {
  throw new Error(`Invalid zoom spec "${zoomSpec}": expected integers in 0..8 (e.g. 3 or 6)`);
}

network.offline = args.includes('--offline');
network.noCache = args.includes('--no-cache');
const force = args.includes('--force') || network.noCache;
const terrainOnly = args.includes('--terrain-only');
const imageryOnly = args.includes('--imagery-only');
const px = flag('px') ? Number(flag('px')) : undefined;
const quality = flag('quality') ? Number(flag('quality')) : undefined;
const outDir = flag('out') || join(PLACES_DIR, 'tiles');

const db = openIndex();
ensureSourcesSeeded(db, DEFAULT_SOURCES);
await bakeGlobalZooms(db, zooms, {
  outDir,
  terrain: !imageryOnly,
  imagery: !terrainOnly,
  pixels: px,
  quality,
  force,
});
