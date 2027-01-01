// Buildings, or bridges, measured from a laser scan, for places that no open model has. Run by hand; what it
// writes is in Git, and place/cityTiles.ts puts it in the tiles:
//   pnpm scan-buildings logan     scans/logan.json (what is where) -> scans/logan.solids.json
// The scans are the USGS's (3DEP, public domain), in Entwine point tiles; a few hundred MB, kept in the build cache.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mark, readScan } from './place/lidar.ts';
import { bridgeOutlines } from './place/libraryBridges.ts';
import { buildingsOf, compact, packed } from './place/scannedBlocks.ts';
import { clearDecks, deckParts, leaveOut } from './place/scannedDecks.ts';
import { triangulate } from './place/triangulate.ts';
import { PASSENGER_BRIDGE, type ScannedBuilding, type ScanPlan } from './place/scanned.ts';
import { help } from '../../../../scripts/help.ts';

help(import.meta.url);

const name = process.argv[2];
if (!name) throw new Error('usage: scan-buildings <name of a file in scans/>');
const at = (file: string) => fileURLToPath(new URL(`../scans/${file}`, import.meta.url));
const plan = JSON.parse(readFileSync(at(`${name}.json`), 'utf8')) as ScanPlan;
const { area } = plan, scan = await readScan(plan), { width: W, height: H, top: roof, latAt, lonAt } = scan;

if (plan.bridges) {
  const { unmarked, skip = [] } = plan.bridges;
  if (!unmarked && scan.inside) leaveOut(roof, W, H, scan.inside); // another plan's
  const not = mark([...skip.map(({ outline }) => outline), ...bridgeOutlines(plan.origin)].map((outline) => outline.map(([x, z]) => [(x - area.west) / scan.cell, (z - area.south) / scan.cell] as const)), W, H);
  for (let o = 0; o < roof.length; o++) if (not[o]) roof[o] = NaN;
  clearDecks(roof, W, H, unmarked ? scan.inside!.map((is, o) => (not[o] ? 0 : is)) : Uint8Array.from(roof, (v) => (v === v ? 1 : 0)), unmarked && scan); // no deck beside them grows into them
  const decks = deckParts(scan, plan.bridges, area, triangulate).map(({ x, z, solid }): ScannedBuilding => ({
    name: plan.rest.name, bridge: true, facade: 'plain', wall: plan.rest.wall, ...(plan.rest.roof && { roof: plan.rest.roof }), lat: +latAt(area.south + z).toFixed(7), lon: +lonAt(area.west + x).toFixed(7), ...packed(compact(solid)),
  }));
  write(decks);
  process.exit();
}
function write(buildings: ScannedBuilding[]) {
  writeFileSync(at(`${name}.solids.json`), `[\n${buildings.map((b) => JSON.stringify(b)).join(',\n')}\n]\n`);
  for (const b of buildings.filter((b) => b.name !== PASSENGER_BRIDGE && !b.bridge)) console.log(`${b.name}: ${b.triangles.length / 3} triangles`);
  console.log(`${buildings.length} buildings, ${buildings.reduce((n, b) => n + b.triangles.length / 3, 0)} triangles`);
}
write(buildingsOf(scan, plan));
