// How well the bridges of a city join the land: each place where a street goes onto a deck or off it, by the game's own rule
// (core deckRoads.ts), with the gap in the drawn road there and the step in height. For checkBridges.ts (pnpm check-bridges ends CITY).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DeckTops, FALL, followRoads, ON, roadOf, type Road, type RoadPlace } from '@f-light/core/deckRoads';
import { decodeStreetTile } from '@f-light/core/worldStreets';
import { landOf } from './place/deckCheck.ts';
import { fitBridges } from '@f-light/core/cityModels';
import { cityOf, decodeCityTile, localToGeo, tileBounds, tileRect, WORLD_BUILDING_ZOOM, type CityId, type Street, type TileKey } from './place/simCore.ts';

/** Places are this far apart, m: how fine the gaps are. */
const STEP = 1;
/** A gap is looked along no further than this, m. */
const FAR = 80;
/** Ends of lines this near to each other are one place, m. */
const SAME = 0.6;
/** Ends nearer to each other than this are one end of a bridge with several lanes, m. */
const NEAR = 15;
/** What one sees from 300 m: a gap or a step over this, m. */
const SEEN = { gap: 2, step: 0.3 };

interface Way extends Road { street: Street }
interface End { lat: number; lon: number; /** The road is drawn nowhere for so far from the deck's edge: as streets were drawn before they went over decks, and now, m. */ before: number; now: number; /** The deck's edge over the ground, m. */ step: number; /** What is left of that where no bank takes the road down, m. */ left: number; kind: string }

export function bridgeEnds(places: string, city: CityId): { ends: End[]; /** The streets' length on decks, m. */ decked: number; /** And over holes between decks, m. */ hangs: number; tiles: number } {
  const dir = (kind: string) => join(places, 'tiles', kind), z = WORLD_BUILDING_ZOOM;
  const tiles: TileKey[] = readdirSync(join(dir('city'), `${z}`)).flatMap((x) => readdirSync(join(dir('city'), `${z}`, x)).filter((f) => f.endsWith('.bin')).map((f) => ({ z, x: +x, y: +f.slice(0, -4) }))).filter((t) => cityOf(t) === city);
  const read = (kind: string, { z: zoom, x, y }: TileKey) => { const file = join(dir(kind), `${zoom}/${x}/${y}.bin`); return existsSync(file) ? new Uint8Array(readFileSync(file)) : undefined; };
  if (!tiles.length) return { ends: [], decked: 0, hangs: 0, tiles: 0 };
  const all = tiles.map(tileBounds), origin = { lat: (Math.min(...all.map((b) => b.south)) + Math.max(...all.map((b) => b.north))) / 2, lon: (Math.min(...all.map((b) => b.west)) + Math.max(...all.map((b) => b.east))) / 2, elevation: 0 };
  const decks = new DeckTops(), streets: Street[] = [], land = landOf(origin, read);
  for (const tile of tiles) {
    const r = tileRect(origin, tile), lines = read('streets', tile);
    const own = decodeCityTile(read('city', tile)!);
    fitBridges(own, tile, origin);
    for (const b of own.buildings) if (b.sea) decks.add(b, r.x0 + b.u * (r.x1 - r.x0), r.z0 + b.v * (r.z1 - r.z0), 0);
    if (lines) streets.push(...decodeStreetTile(lines, tile, origin));
    else console.warn(`no streets in ${z}/${tile.x}/${tile.y}`);
  }
  const ways = streets.map((street): Way => ({ ...roadOf(street, STEP), street }));
  followRoads(ways, decks, land);

  // Where lines meet: any corner of one.
  const nodes = new Map<string, { way: Way; i: number }[]>(), cell = (v: number) => Math.round(v / SAME);
  for (const way of ways) way.places.forEach(({ x, z: n }, i) => {
    if (i && i < way.places.length - 1 && !way.street.points.some(([a, b]) => a === x && b === n)) return;
    const k = `${cell(x)},${cell(n)}`, list = nodes.get(k);
    if (list) list.push({ way, i }); else nodes.set(k, [{ way, i }]);
  });
  const others = (way: Way, { x, z: n }: RoadPlace) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => nodes.get(`${cell(x) + i},${cell(n) + j}`) ?? [])).filter((o) => o.way !== way);
  const onDeck = ({ way, i }: { way: Way; i: number }) => way.follows && way.places[i].on === ON.deck;
  const drawnNow = (way: Way, i: number) => (way.follows ? way.places[i].on !== ON.nothing : !way.street.bridge);
  const drawnBefore = (way: Way, i: number) => !way.street.bridge && !onDeck({ way, i });
  /** How far from a place on, along the line and those that go on from its end, until the road is drawn. */
  const gap = (way: Way, from: number, step: 1 | -1, drawn: (way: Way, i: number) => boolean, gone = 0, been = new Set<Way>()): number => {
    been.add(way);
    for (let i = from; i >= 0 && i < way.places.length; i += step) {
      const far = gone + Math.abs(way.places[i].along - way.places[from].along);
      if (far > FAR) return FAR;
      if (drawn(way, i)) return far;
    }
    const last = way.places[step > 0 ? way.places.length - 1 : 0], far = gone + Math.abs(last.along - way.places[from].along);
    return Math.min(FAR, ...others(way, last).filter((o) => !been.has(o.way)).map((o) => Math.min(gap(o.way, o.i, 1, drawn, far, new Set(been)), gap(o.way, o.i, -1, drawn, far, new Set(been)))));
  };

  const ends: (End & { x: number; z: number })[] = [];
  let decked = 0, hangs = 0;
  const end = (way: Way, last: number, next: { way: Way; i: number }, to: 1 | -1) => {
    const { x, z: n, y } = way.places[last], [lat, lon] = localToGeo(origin, x, n), beside = next.way.places[next.i], step = y - land(beside.x, beside.z), gone = next.way === way ? Math.abs(beside.along - way.places[last].along) : 0;
    const of = (drawn: (way: Way, i: number) => boolean) => { const far = gap(next.way, next.i, to, drawn); return far ? Math.min(FAR, far + gone) : 0; };
    ends.push({ x, z: n, lat, lon, before: of(drawnBefore), now: of(drawnNow), step, left: beside.on === ON.bank || (beside.on === ON.ground && Math.abs(step) <= FALL) ? 0 : step, kind: way.street.kind });
  };
  for (const way of ways) {
    if (!way.follows) continue;
    const { places: at } = way;
    at.forEach((p, i) => {
      if (p.hangs && i) hangs += p.along - at[i - 1].along;
      if (p.on !== ON.deck) return;
      if (i) decked += p.along - at[i - 1].along;
      for (const step of [1, -1] as const) {
        const next = i + step;
        if (next >= 0 && next < at.length) { if (at[next].on !== ON.deck) end(way, i, { way, i: next }, step); continue; }
        const there = others(way, p);
        if (!there.length || there.some(onDeck)) continue; // the edge of what there is, or it goes on on the deck
        const o = there.find((t) => !t.way.street.bridge) ?? there[0];
        end(way, i, o, o.i === 0 ? 1 : -1);
      }
    });
  }
  // The lanes of one bridge end together: the worst of them.
  const worst: typeof ends = [];
  for (const e of ends.sort((a, b) => b.now - a.now || b.before - a.before || Math.abs(b.step) - Math.abs(a.step))) if (!worst.some((w) => Math.hypot(w.x - e.x, w.z - e.z) < NEAR)) worst.push(e);
  return { ends: worst, decked, hangs, tiles: tiles.length };
}

const middle = (all: number[]) => [...all].sort((a, b) => a - b)[all.length >> 1] ?? 0;
export function tellEnds(places: string, city: CityId, top: number) {
  const from = Date.now(), { ends, decked, hangs, tiles } = bridgeEnds(places, city), share = (is: (e: End) => boolean) => ends.filter(is).length;
  for (const e of ends.slice(0, top)) console.log(`  gap ${e.now.toFixed(0).padStart(3)} m (without roads on decks ${e.before.toFixed(0).padStart(3)})  step ${e.step.toFixed(1).padStart(5)} m  ${e.lat.toFixed(5)},${e.lon.toFixed(5)}  ${e.kind}`);
  console.log(`${city}: ${ends.length} ends of bridges on ${tiles} tiles, ${(decked / 1000).toFixed(1)} km of street on decks, ${(hangs / 1000).toFixed(1)} km over holes between them (${Math.round((Date.now() - from) / 1000)} s)
  gap over ${SEEN.gap} m: ${share((e) => e.now > SEEN.gap)} now, ${share((e) => e.before > SEEN.gap)} with no road on decks (middle ${middle(ends.map((e) => e.now))} and ${middle(ends.map((e) => e.before)).toFixed(0)} m)
  the deck's edge over the ground by more than ${SEEN.step} m: ${share((e) => e.step > SEEN.step)}, over 1 m: ${share((e) => e.step > 1)} (middle ${middle(ends.map((e) => Math.abs(e.step))).toFixed(2)} m)
  of these no bank takes the road down: ${share((e) => e.left > SEEN.step)}, over 1 m: ${share((e) => e.left > 1)}`);
}
