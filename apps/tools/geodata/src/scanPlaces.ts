// The laser scan against the tiles we made: what stands where, and where the two differ, in words and in one picture.
//   pnpm places scan at 38.8819,-77.0112                      what is there: ground, tops, faults, two sections in numbers; and a picture
//   ... --radius 60 --along 45                                so far round it, m; the first section's way, degrees from north (the other goes across)
//   pnpm places scan rank washington                          all its built tiles: the worst faults first, by what one would see from 300 m
//   ... --top 40 --box 38.86,-77.06,38.9,-77.0                so many lines; only tiles that meet south,west,north,east
//   ... --kind hole,hangs --lanes 3                           only these kinds; tiles at once
// Both: --places DIR, other tiles than the live ones: a folder, or the name of a trial (pnpm places trial).
// The scan: of a city the one in place/cityScans.ts, or a newer public one that has the place; anywhere else in America the newest.
// Kinds: missing (the scan has a building), extra (the scan has bare ground), height, hole and no deck (of a bridge), deck (off its height), lies (flat
// on the water or ground under the scan's), step, hangs (touches nothing), ground. "Maybe changed since": the scan or the model is older than that.
// Nothing under about 6 m across or 3 m high counts. Trees, cars, cranes and ships do not. rank is heavy: pnpm job run NAME --heavy -- pnpm places scan rank ...
// A tile takes half a minute to a minute the first time (its scan is fetched, and only a grid of it kept), then 10 s, and nothing while neither has changed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { help } from '../../../../scripts/help.ts';
import { inLanes, lane } from './cityLanes.ts';
import { keepFile, keptFile } from './keepFile.ts';
import { BUILD_CACHE, COMPUTER_SETTINGS, DATA, PLACES_DIR } from './paths.ts';
import { CITY_SCANS, scansOf, type Flown } from './place/cityScans.ts';
import { projectOf } from './place/lidar.ts';
import { readOurs, type Ours, type ReadTile, type TileKind } from './place/ourGround.ts';
import { compare, type Fault, type FaultKind } from './place/scanCompare.ts';
import { scanPicture } from './place/scanPicture.ts';
import { readSeen, sawOf, type Frame, type Seen } from './place/scanSeen.ts';
import { ancestorTile, cityOf, geoToLocal, localToGeo, MAX_TERRAIN_ZOOM, tileBounds, tileName, tileOf, tileRect, WORLD_BUILDING_ZOOM, type GeoPoint, type TileKey } from './place/simCore.ts';
import { placesOf } from './place/trial.ts';

help(import.meta.url);

/** A tile is looked at this far over its edge, m: what the edge cuts is judged whole. */
const OVER = 30;
/** At most as many at once: each wants a core, 1 GB and the line. */
const LANES = 4;
/** What is kept is thrown away when one of these changes. */
const RULES = ['scanCompare', 'ourGround', 'scanSeen', 'unmarkedRoofs', 'cityScans'].map((f) => readFileSync(new URL(`place/${f}.ts`, import.meta.url)));

interface Placed extends Fault { lat: number; lon: number; /** Of the scan that says so. */ year?: number }
interface Found { stamp: string; scans: string[]; faults: Placed[]; seconds: number }

const placesDir = process.env.F_LIGHT_PLACES ? PLACES_DIR : livePlaces();

function settings(): { places?: string; placeWork?: string } { return existsSync(COMPUTER_SETTINGS) ? JSON.parse(readFileSync(COMPUTER_SETTINGS, 'utf8')) : {}; }
function livePlaces() { return resolve(settings().places ?? PLACES_DIR); }
function readerOf(places: string): ReadTile { return (kind, tile) => keptFile(fileOf(places, kind, tile)); }
function fileOf(places: string, kind: TileKind, tile: TileKey) { return join(places, 'tiles', kind, `${tileName(tile)}.bin`); }

async function main() {
  const { values: o, positionals: [what, where] } = parseArgs({ allowPositionals: true, options: {
    radius: { type: 'string', default: '60' }, along: { type: 'string', default: '90' }, places: { type: 'string' }, top: { type: 'string', default: '40' }, box: { type: 'string' },
    kind: { type: 'string' }, lanes: { type: 'string', default: '3' }, out: { type: 'string' },
  } });
  const trial = o.places && /^[\w-]+$/.test(o.places) ? placesOf(join(settings().placeWork ?? join(DATA, 'place-work'), 'trials', o.places)) : undefined;
  const places = trial && existsSync(trial) ? trial : o.places ? resolve(o.places) : placesDir;
  if (!existsSync(join(places, 'tiles', 'terrain'))) throw new Error(`No tiles in ${places}`);
  const out = resolve(o.out ?? join(DATA, 'scans-compared'));
  const at = /^(-?[\d.]+),(-?[\d.]+)$/.exec(where ?? '');
  if (what === 'at' && at) return inspect({ lat: +at[1], lon: +at[2], elevation: 0 }, +o.radius, +o.along, places, out);
  if (what === 'rank' && where && Object.hasOwn(CITY_SCANS, where)) return rank(where, places, { top: +o.top, box: o.box?.split(',').map(Number), kinds: o.kind?.split(','), lanes: Math.min(LANES, +o.lanes), out });
  throw new Error(`usage: pnpm places scan at LAT,LON | rank ${Object.keys(CITY_SCANS).join(' | ')}; more with --help`);
}

/** One tile's faults, as they were if nothing has changed. */
async function look(tile: TileKey, places: string): Promise<Found> {
  const from = Date.now(), city = cityOf(tile)!, b = tileBounds(tile), origin = { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2, elevation: 0 }, scans = await scansOf(b, city);
  if (!scans.length) throw new Error(`no scan of ${tileName(tile)}`);
  const stamp = stampOf(tile, places, scans.flatMap((s) => s.scan)), file = join(BUILD_CACHE, 'scan-seen', 'faults', `${tileName(tile).replaceAll('/', '-')}.json`), kept = keptFile(file);
  if (kept) { const was = JSON.parse(kept.toString()) as Found; if (was.stamp === stamp) return was; }
  const r = tileRect(origin, tile), x0 = Math.floor(r.x0) - OVER, z0 = Math.floor(r.z0) - OVER, frame: Frame = { origin, x0, z0, width: Math.ceil(r.x1) + OVER - x0, height: Math.ceil(r.z1) + OVER - z0, cell: 1 };
  const ours = readOurs(readerOf(places), frame), faults: Placed[] = [], used: Flown[] = [], newer: ReturnType<typeof sawOf>[] = [];
  // The newest scan says what it saw, and the next one only what is left.
  for (const scan of scans) {
    const seen = await readSeen(scan.scan, frame), saw = sawOf(seen, ours);
    for (const f of compare(seen, ours, { scanYear: scan.year, modelYear: CITY_SCANS[city]?.model }).faults) {
      const i = Math.floor(f.x - x0), j = Math.floor(f.z - z0);
      if (f.x < r.x0 || f.x >= r.x1 || f.z < r.z0 || f.z >= r.z1 || (scan !== scans.at(-1) && !saw.at(i, j)) || newer.some((n) => n.at(i, j))) continue;
      const [lat, lon] = localToGeo(origin, f.x, f.z);
      faults.push({ ...f, lat, lon, year: scan.year });
    }
    used.push(scan);
    if (saw.all) break;
    newer.push(saw);
  }
  const found: Found = { stamp, scans: used.map((s) => `${s.scan.map(projectOf).join(' + ')} (${s.year})`), seconds: Math.round((Date.now() - from) / 1000), faults };
  keepFile(file, JSON.stringify(found));
  return found;
}

/** What the first scan saw that has no gaps there, or the last. */
async function bestOf(scans: readonly Flown[], ours: Ours, read: (scan: readonly string[]) => Promise<Seen>) {
  for (const scan of scans.slice(0, -1)) { const seen = await read(scan.scan); if (sawOf(seen, ours).all) return { scan, seen }; }
  const scan = scans.at(-1)!;
  return { scan, seen: await read(scan.scan) };
}

/** Another one whenever a file changes that the tile's faults are found from. */
function stampOf(tile: TileKey, places: string, scan: readonly string[]): string {
  const hash = createHash('sha1').update(scan.join()), add = (kind: TileKind, key: TileKey) => { const is = statSync(fileOf(places, kind, key), { throwIfNoEntry: false }); if (is) hash.update(`${kind}${tileName(key)} ${is.size} ${is.mtimeMs}`); };
  for (const rules of RULES) hash.update(rules);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const kind of ['city', 'buildings', 'piers'] as const) add(kind, { z: tile.z, x: tile.x + i, y: tile.y + j });
  for (let z = 9; z <= MAX_TERRAIN_ZOOM; z++) {
    if (z <= tile.z) { add('terrain', ancestorTile(tile, z)); if (z === 12) add('water', ancestorTile(tile, z)); }
    else { const k = 2 ** (z - tile.z); for (let i = -1; i <= k; i++) for (let j = -1; j <= k; j++) add('terrain', { z, x: tile.x * k + i, y: tile.y * k + j }); }
  }
  return hash.digest('hex');
}

const WORD: Record<FaultKind, string> = {
  missing: 'building missing', extra: 'nothing there in the scan', height: 'building off its height', hole: 'hole in a deck', 'no deck': 'deck missing', deck: 'deck off its height', lies: 'deck lies on water or ground',
  step: 'step in a deck', hangs: 'hangs in the air', ground: 'ground off its height',
};
const m = (v: number) => v.toFixed(1), signed = (v: number) => `${v > 0 ? '+' : ''}${m(v)}`;
function tell(f: Fault): string {
  const how = f.kind === 'missing' || f.kind === 'hole' || f.kind === 'no deck' ? `${m(-f.off)} m high` : f.kind === 'extra' ? `${m(f.off)} m high` : f.kind === 'hangs' ? `${m(f.off)} m over the ground` : f.kind === 'step' ? `${m(f.off)} m` : `${signed(f.off)} m`;
  return `${WORD[f.kind].padEnd(28)} ${how.padEnd(21)} ${`${Math.round(f.wide)} x ${Math.round(f.long)} m`.padEnd(13)} ${`${Math.round(f.area)} m²`.padEnd(9)}${f.ours === undefined ? '' : ` ours ${m(f.ours)}`}${f.scan === undefined ? '' : `, scan ${m(f.scan)} m`}${f.changed ? `; maybe changed since: ${f.changed}` : ''}`;
}

async function rank(city: string, places: string, { top, box, kinds, lanes, out }: { top: number; box?: number[]; kinds?: string[]; lanes: number; out: string }) {
  const from = Date.now(), dir = join(places, 'tiles', 'city', `${WORLD_BUILDING_ZOOM}`);
  const tiles = readdirSync(dir).flatMap((x) => readdirSync(join(dir, x)).map((f): TileKey => ({ z: WORLD_BUILDING_ZOOM, x: +x, y: +f.slice(0, -4) }))).filter((t) => {
    const b = tileBounds(t);
    return cityOf(t) === city && (!box || (b.south < box[2] && b.north > box[0] && b.west < box[3] && b.east > box[1]));
  });
  const all: Found[] = [];
  process.env.F_LIGHT_PLACES = places;
  const failed = await inLanes<Found>(fileURLToPath(import.meta.url), lanes, tiles, (one, t) => { all.push(one); console.error(`${all.length} of ${tiles.length}: ${tileName(t)}, ${one.faults.length} faults, ${one.seconds} s`); });
  const maps = mapsIn(places), shown: (Placed & { shot?: string })[] = [];
  for (const f of all.flatMap((t) => t.faults).sort((a, b) => b.score - a.score)) {
    if ((kinds && !kinds.includes(f.kind)) || (box && (f.lat < box[0] || f.lon < box[1] || f.lat > box[2] || f.lon > box[3]))) continue;
    // One bridge is many pieces, and a tile's edge cuts a house in two.
    if (shown.some((s) => s.kind === f.kind && Math.hypot(...geoToLocal({ lat: s.lat, lon: s.lon, elevation: 0 }, f.lat, f.lon)) < Math.max(OVER, s.long / 2))) continue;
    shown.push({ ...f, shot: shotOf(f, maps) });
  }
  mkdirSync(out, { recursive: true });
  const file = join(out, `${city}.json`);
  writeFileSync(file, `${JSON.stringify({ city, places, tiles: tiles.length, scans: [...new Set(all.flatMap((t) => t.scans))], faults: shown.map(({ x: _x, z: _z, ...f }, i) => ({ place: i + 1, ...f })) }, null, 1)}\n`);
  shown.slice(0, top).forEach((f, i) => { console.log(`${String(i + 1).padStart(3)}  ${String(f.score).padStart(5)}  ${f.lat.toFixed(5)},${f.lon.toFixed(5)}  ${tell(f)}\n            ${f.shot}`); });
  const count = Object.keys(WORD).map((kind) => `${kind} ${shown.filter((f) => f.kind === kind).length}`).join(', ');
  console.log(`${city}: ${tiles.length} tiles, ${shown.length} faults (${count}), ${shown.filter((f) => f.changed).length} of them maybe changed since; ${Math.round((Date.now() - from) / 1000)} s\n${file}`);
  if (failed.length) { console.error(`${failed.length} tiles could not be looked at: ${failed.map(tileName).join(', ')}`); process.exitCode = 1; }
}

function mapsIn(places: string) {
  return readdirSync(places).flatMap((slug) => {
    const file = join(places, slug, 'place.json');
    return existsSync(file) ? [{ slug, origin: { ...(JSON.parse(readFileSync(file, 'utf8')) as { origin: GeoPoint }).origin, elevation: 0 } }] : [];
  });
}
/** A picture of it from the map that starts nearest. */
function shotOf(f: Placed, maps: ReturnType<typeof mapsIn>): string | undefined {
  const near = maps.map(({ slug, origin }) => ({ slug, at: geoToLocal(origin, f.lat, f.lon) })).sort((a, b) => Math.hypot(...a.at) - Math.hypot(...b.at))[0];
  const away = Math.round(Math.max(120, Math.min(400, 2.5 * f.long)));
  return near && `pnpm shot --map ${near.slug} --at=${near.at.map(Math.round).join()} --away ${away} --up ${Math.round(away / 2)}`;
}

async function inspect(origin: GeoPoint, radius: number, along: number, places: string, out: string) {
  const cell = 1, side = 2 * (radius + 6), frame: Frame = { origin, x0: -side * cell / 2, z0: -side * cell / 2, width: side, height: side, cell };
  const [south, west] = localToGeo(origin, -radius, -radius), [north, east] = localToGeo(origin, radius, radius), tile = tileOf(origin.lat, origin.lon, WORLD_BUILDING_ZOOM), city = cityOf(tile);
  const scans = (await scansOf({ south, west, north, east }, city)).filter((s) => s.whole);
  if (!scans.length) throw new Error('No scan known there: outside America only the cities of place/cityScans.ts have one');
  // The ways of the two sections, and the scan's points beside each.
  const ways = [along, along + 90].map((d) => { const a = d * Math.PI / 180; return { degrees: (d % 360 + 360) % 360, x: Math.sin(a), z: Math.cos(a), points: [] as [number, number][] }; });
  const ours = readOurs(readerOf(places), frame, true), { scan, seen } = await bestOf(scans, ours, (s) => { for (const w of ways) w.points.length = 0; return readSeen(s, frame, { spacing: 0.35, keep: false, points: (x, y, z) => { for (const w of ways) if (Math.abs(x * w.z - z * w.x) < 0.6) w.points.push([x * w.x + z * w.z, y]); } }); });
  const compared = compare(seen, ours, { scanYear: scan.year, modelYear: city && CITY_SCANS[city]?.model }), { ground, stands, faults } = compared;
  const inside = Array.from({ length: side * side }, (_, o) => o).filter((o) => { const i = (o % side + 0.5) * cell + frame.x0, j = (Math.floor(o / side) + 0.5) * cell + frame.z0; return Math.abs(i) < radius && Math.abs(j) < radius; });
  const top = ours.roof.map((y, o) => (y === y && !(ours.deck[o] > y) ? y : ours.deck[o])), say = (v: number) => (v === v ? m(v) : 'none');
  const middle = (v: number[], share = 0.5) => v.sort((a, b) => a - b)[Math.floor(v.length * share)] ?? NaN, at = (x: number, z: number) => Math.floor((z - frame.z0) / cell) * side + Math.floor((x - frame.x0) / cell);
  const way = (x: number, z: number) => `${Math.round(Math.hypot(x, z))} m ${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(Math.atan2(x, z) / Math.PI * 4 + 8) % 8]}`;
  const highest = (of: Float32Array) => { const o = inside.reduce((a, b) => (of[b] > (of[a] === of[a] ? of[a] : -Infinity) ? b : a), inside[0]); return of[o] === of[o] ? `${m(of[o])} m, ${way((o % side + 0.5) * cell + frame.x0, (Math.floor(o / side) + 0.5) * cell + frame.z0)}` : 'none'; };
  const hit = inside.filter((o) => seen.hits[o]), sides = hit.map((o) => ours.land[o] - ground[o]), built = (of: Float32Array) => Math.round(100 * inside.filter((o) => of[o] === of[o]).length / inside.length), o = at(0, 0);

  console.log(`${origin.lat},${origin.lon}${city ? ` (${city})` : ''}, ${2 * radius} x ${2 * radius} m. Scan: ${scan.scan.map(projectOf).join(' + ')}, ${scan.year ?? 'year unknown'}. Heights are m from the sea; places are from the middle.`);
  console.log(`In the middle:  ground ours ${say(ours.land[o])}, scan ${say(ground[o])}; what stands there ours ${say(top[o])}${ours.deck[o] === ours.deck[o] ? ' (deck)' : ours.shown[o] ? ' (open map)' : ''}, scan ${say(stands[o])}${stands[o] !== stands[o] && seen.high[o] - ground[o] > 1.5 ? ` (leaves, wires or cars up to ${m(seen.high[o])})` : ''}${ours.wet[o] ? '; water' : ''}`);
  console.log(`Ground:         ours ${signed(middle(sides))} m in the middle, nine in ten between ${signed(middle(sides, 0.05))} and ${signed(middle(sides, 0.95))} m`);
  console.log(`Stands there:   ours on ${built(top)} %, scan on ${built(stands)} %, the open map's buildings on ${built(ours.mapped)} %; highest ours ${highest(top)}; scan's roofs and decks ${highest(stands)}`);
  const close = faults.filter((f) => Math.max(Math.abs(f.x), Math.abs(f.z)) < radius);
  console.log(close.length ? `Differs (${close.length}):` : 'Nothing differs by what one would see from 300 m.');
  for (const f of close.slice(0, 12)) console.log(`  ${way(f.x, f.z).padEnd(9)} ${tell(f)}`);
  for (const w of ways) {
    const step = Math.max(2, Math.ceil(radius / 12)), from = Math.ceil(-radius / step) * step, row = (name: string, of: (o: number) => number) => {
      let line = `  ${name.padEnd(12)}`;
      for (let d = from; d <= radius; d += step) { const v = of(at(d * w.x, d * w.z)); line += (v === v ? m(v) : '-').padStart(6); }
      console.log(line);
    };
    console.log(`Section towards ${Math.round(w.degrees)}°, every ${step} m:\n  ${'m'.padEnd(12)}${Array.from({ length: Math.floor((radius - from) / step) + 1 }, (_, i) => String(from + i * step).padStart(6)).join('')}`);
    row('scan stands', (q) => stands[q]); row('ours stands', (q) => top[q]); row('scan any', (q) => seen.high[q]); row('scan ground', (q) => ground[q]); row('ours ground', (q) => ours.land[q]);
  }
  mkdirSync(out, { recursive: true });
  const file = join(out, `at-${origin.lat}_${origin.lon}.png`);
  await scanPicture(file, { title: `${origin.lat}, ${origin.lon}   scan ${scan.scan.map(projectOf).join(' + ')}`, seen, ours, compared, ways, radius });
  console.log(file);
}

if (process.send) lane(async (tile) => look(tile, placesDir));
else await main().catch((err: unknown) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; });
