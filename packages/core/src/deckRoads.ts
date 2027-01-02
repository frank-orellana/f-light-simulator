// How a street runs over the decks of bridges, which come from another source (cityModels.ts) than the street (streetFile.ts): where it is
// on a deck, on which of several over each other, and where on the ground. One rule for every city and every kind of deck; the game draws
// the road by it (apps/web streetRibbons.ts), and geodata counts by it how well bridges join the land (bridgeEnds.ts).
import type { CityBuilding } from './cityModels.ts';

/** A face that looks up by less is no road: the side of a beam or an arch. */
const LEVEL = 0.9;
/** Side of the cells that the tops are looked up in, m. */
const CELL = 16;
/** Tops nearer to each other than this are one deck, m: a pier's or a beam's is under the road's. */
const ONE = 3;
/** A place, and those round it that a bridge's road is looked for at, m: a street's line may run along the walk. */
const BESIDE = [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [4, 4], [4, -4], [-4, 4], [-4, -4]] as const;

/**
 * What the roads of the library's bridges are painted (data/models, materials `asphalt`, `road`): such a top is a road with its own lines and walks beside it. A tile
 * says nothing else of where a deck is from, and no other source has just these; test/deckRoads.test.ts holds them against the models.
 */
const PAINTED: ReadonlySet<number> = new Set([0x77777a, 0x807e7c, 0x969592, 0x747476, 0x6f6f71, 0x7a7a7b, 0x63615c]);
/** Whether a bridge's top is a road that is drawn already. */
export const hasRoad = ({ facade, roof: [r, g, b] }: Pick<CityBuilding, 'facade' | 'roof'>) => facade === 'lanes' || PAINTED.has(r * 65536 + g * 256 + b);

/** The tops of bridges in a piece of ground. positions, normals, indices: of those to lay a road on, without those that have one (hasRoad), as a part of the ground has them. */
export class DeckTops {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly indices: number[] = [];
  /** Nine numbers a triangle, and which are in each cell. */
  private readonly t: number[] = [];
  private readonly cells = new Map<number, number[]>();
  /** Which of them are a road already, by where their numbers start. */
  private readonly drawn = new Set<number>();

  /** A bridge's, with its place at (x, z) and the sea at that height; only what meets the box. */
  add({ points: p, faces, own, facade, roof }: CityBuilding, x: number, z: number, sea: number, box?: { x0: number; z0: number; x1: number; z1: number }) {
    const isRoad = hasRoad({ facade, roof });
    for (let f = 0; f < own; f++) {
      const c = faces[f].corners;
      for (let i = 0; i < c.length; i += 3) {
        const a = 3 * c[i], b = 3 * c[i + 1], d = 3 * c[i + 2], ax = x + p[a], az = z + p[a + 2], bx = x + p[b], bz = z + p[b + 2], dx = x + p[d], dz = z + p[d + 2];
        const x0 = Math.min(ax, bx, dx), x1 = Math.max(ax, bx, dx), z0 = Math.min(az, bz, dz), z1 = Math.max(az, bz, dz);
        if (box && (x0 > box.x1 || x1 < box.x0 || z0 > box.z1 || z1 < box.z0)) continue;
        const ux = bx - ax, uy = p[b + 1] - p[a + 1], uz = bz - az, vx = dx - ax, vy = p[d + 1] - p[a + 1], vz = dz - az;
        const nx = uz * vy - uy * vz, ny = ux * vz - uz * vx, nz = uy * vx - ux * vy, size = Math.hypot(nx, ny, nz);
        if (!(ny > LEVEL * size)) continue;
        const at = this.t.length, corners = [ax, sea + p[a + 1], az, bx, sea + p[b + 1], bz, dx, sea + p[d + 1], dz];
        this.t.push(...corners);
        for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++) {
          const k = keyOf(ix, iz), cell = this.cells.get(k);
          if (cell) cell.push(at); else this.cells.set(k, [at]);
        }
        if (isRoad) { this.drawn.add(at); continue; }
        const n = this.positions.length / 3;
        this.positions.push(...corners);
        for (let k = 0; k < 3; k++) { this.normals.push(nx / size, ny / size, nz / size); this.indices.push(n + k); }
      }
    }
  }

  get empty() { return !this.t.length; }

  /** Whether the deck at this height over a place is a road already, or the walk beside one. */
  isRoad(x: number, z: number, y: number): boolean {
    return this.drawn.size > 0 && BESIDE.some(([a, b]) => this.over(x + a, z + b).some(([top, f]) => this.drawn.has(f) && Math.abs(top - y) < ONE));
  }

  /** The height of each top over a place, and where its numbers start. */
  private over(x: number, z: number): [y: number, f: number][] {
    const { t } = this, all: [number, number][] = [];
    for (const f of this.cells.get(keyOf(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const ax = t[f] - x, az = t[f + 2] - z, bx = t[f + 3] - x, bz = t[f + 5] - z, cx = t[f + 6] - x, cz = t[f + 8] - z;
      const a = bx * cz - bz * cx, b = cx * az - cz * ax, c = ax * bz - az * bx, sum = a + b + c;
      if (!sum || Math.min(a, b, c) * Math.sign(sum) < 0 || Math.max(a, b, c) * Math.sign(sum) < 0) continue;
      all.push([(a * t[f + 1] + b * t[f + 4] + c * t[f + 7]) / sum, f]);
    }
    return all;
  }

  /** The heights of the decks over a place, from the highest down: of tops close under each other the highest. */
  at(x: number, z: number): number[] {
    const all = this.over(x, z).map(([y]) => y);
    if (all.length < 2) return all;
    all.sort((p, q) => q - p);
    const out = [all[0]];
    for (const y of all) if (out[out.length - 1] - y > ONE) out.push(y);
    return out;
  }
}
const keyOf = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);

/** Places along a road are looked at this far apart, m. */
export const ROAD_STEP = 4;
/** From one place to the next a road goes up or down by no more than this, m, and by so much more for each metre that nothing was under it, up to `most`. */
const CLIMB = { step: 1, blind: 0.1, most: 3 };

/** What is under a road at a place: nothing that it could lie on, the ground, a deck, or a bank of its own from a deck's end to the ground. */
export const ON = { nothing: 0, ground: 1, deck: 2, bank: 3 } as const;
export interface RoadPlace { x: number; z: number; /** How far along the line, m. */ along: number; y: number; on: 0 | 1 | 2 | 3; /** A bank in the air, from one deck to the next: what passes under it stays free. */ hangs?: true }
/**
 * Our ground is coarser than a bridge's end, and dips there: the road goes on over the dip, from the deck's edge to where the ground has come up to a line that falls by
 * so much a metre, or if it does not by so much more, no further off than `far`, where its edge is more than `least` over the ground, m. Further off, there is a deck missing.
 */
const BANK = { falls: [0.08, 0.15], far: 45, least: 0.03 };
/**
 * Where a deck has a hole, or none was seen under a higher one, the road goes straight over from the one edge to the other: on a bridge no further than `bridge`, else than `far`, m.
 * The other edge is no higher or lower than `steep` a metre and `step`, m, the way is nearly straight, and the ground is not over it by more than `step`.
 */
const SPAN = { bridge: 80, far: 25, steep: 0.12, step: 0.5, straight: 0.9 };

/** From a deck's last place to the next on the ground a road goes down or up by no more than this, m: else there is a deck missing. */
export const FALL = 0.45;

/** A line's corners and places between them, no further apart than `step`. */
export function placesAlong(line: readonly (readonly [number, number])[], step = ROAD_STEP): RoadPlace[] {
  const out: RoadPlace[] = [];
  let along = 0;
  line.forEach(([x, z], i) => {
    if (i) {
      const [a, b] = line[i - 1], far = Math.hypot(x - a, z - b), n = Math.max(1, Math.ceil(far / step));
      for (let k = 1; k < n; k++) out.push({ x: a + (x - a) * k / n, z: b + (z - b) * k / n, along: along + far * k / n, y: NaN, on: 0 });
      along += far;
    }
    out.push({ x, z, along, y: NaN, on: 0 });
  });
  return out;
}

/** A street's line as places along it, and whether a deck has any of it: then each place says what it lies on. */
export interface Road { bridge: boolean; places: RoadPlace[]; corners: readonly (readonly [number, number])[]; follows: boolean }
export const roadOf = ({ points, bridge }: { points: readonly (readonly [number, number])[]; bridge?: true }, step?: number): Road => ({ bridge: !!bridge, places: placesAlong(points, step), corners: points, follows: false });

/** Lines that meet have a corner each within this of the other's, m. */
const SAME = 0.5;

/**
 * Says of each place of these streets what it lies on and how high. The streets that the map has on bridges are taken as the lines that they make together, and each
 * line takes the way from its one end to the other that costs least (COST): on decks that go on at one height, also where the line runs just beside one. So a ramp
 * under another bridge stays under it, and with its own deck missing there it is nowhere. A street that goes on from the end of such a line is followed from there,
 * as decks go on past what the map calls a bridge. Any other is on the ground, and goes on onto a deck that begins at its height.
 */
export function followRoads(roads: readonly Road[], decks: DeckTops, ground: (x: number, z: number) => number): void {
  for (const _ of followingRoads(roads, decks, ground)); // to the end
}
/** The same a road or a few at a time. */
export function* followingRoads(roads: readonly Road[], decks: DeckTops, ground: (x: number, z: number) => number): Generator<undefined, void> {
  const met = new Map<number, { x: number; z: number; y: number }[]>(), cell = (v: number) => Math.floor(v / SAME);
  const meet = ({ places }: Road) => {
    for (const { x, z, y, on } of [places[0], places[places.length - 1]]) if (on === ON.deck) {
      const k = keyOf(cell(x) % 32768, cell(z) % 32768), list = met.get(k);
      if (list) list.push({ x, z, y }); else met.set(k, [{ x, z, y }]);
    }
  };
  const highAt = (x: number, z: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const m of met.get(keyOf((cell(x) + i) % 32768, (cell(z) + j) % 32768)) ?? []) if (Math.hypot(m.x - x, m.z - z) < SAME) return m.y;
    return undefined;
  };
  for (const chain of chainsOf(roads)) {
    yield* followChain(chain, decks, ground, highAt);
    for (const { road } of chain.parts) if (road.follows) meet(road);
    yield;
  }
  // From one to the next, as long as there are more on decks.
  let left = roads.filter((r) => !r.bridge);
  for (let more = met.size > 0; more;) {
    more = false;
    const on: Road[] = [];
    for (const road of left) {
      const at = road.corners.findIndex(([x, z]) => highAt(x, z) !== undefined);
      if (at < 0) { on.push(road); continue; }
      const [x, z] = road.corners[at];
      if (follow(road, decks, ground, { at: road.places.findIndex((p) => p.x === x && p.z === z), y: highAt(x, z)! })) { meet(road); more = true; }
      yield;
    }
    left = on;
    yield;
  }
  for (const [i, road] of left.entries()) {
    follow(road, decks, ground);
    if (i % 8 === 7) yield;
  }
  yield* bank(roads, decks, ground);
}

const WAYS = [1, -1] as const;
/** The banks from the decks' ends over holes (SPAN) and to the ground (BANK), onto the lines that go on from there too. A bridge with a road of its own needs none: the ground at its ends is made level with it (geodata libraryBridges.ts). */
function* bank(roads: readonly Road[], decks: DeckTops, ground: (x: number, z: number) => number): Generator<undefined, void> {
  const cell = (v: number) => Math.floor(v / SAME) % 32768, met = new Map<number, { road: Road; i: number }[]>();
  const index = () => {
    for (const road of roads) for (const [x, z] of road.corners) {
      const i = road.places.findIndex((p) => p.x === x && p.z === z), k = keyOf(cell(x), cell(z)), list = met.get(k);
      if (list) list.push({ road, i }); else met.set(k, [{ road, i }]);
    }
  };
  type On = { road: Road; i: number; far: number }[];
  /** Ends the way from a deck's end at a place, so far from it: gives how high it is there, or null if there is none this way. */
  type Until = (p: RoadPlace, far: number, land: number, on: On) => number | null | undefined;
  /** From a deck's end (y0) on from place i, `gone` m from it: the places on the way become a bank, if it ends. */
  const over = (road: Road, from: number, way: 1 | -1, y0: number, gone: number, until: Until, hangs: boolean, on: On): boolean => {
    const { places } = road, start = places[from].along;
    for (let i = from; i >= 0 && i < places.length; i += way) {
      const p = places[i], far = gone + Math.abs(p.along - start), land = ground(p.x, p.z);
      const y1 = p.on === ON.bank ? null : until(p, far, land, on);
      if (y1 === null) return false;
      if (y1 !== undefined) {
        for (const o of on) o.road.places[o.i] = { ...o.road.places[o.i], on: ON.bank, y: y0 + (y1 - y0) * o.far / far, ...(hangs && { hangs }) };
        if (p.on === ON.nothing) places[i] = { ...p, on: ON.ground, y: land };
        return true;
      }
      on.push({ road, i, far });
    }
    if (!met.size) index();
    const last = places[way > 0 ? places.length - 1 : 0], far = gone + Math.abs(last.along - start), next: { road: Road; i: number }[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of met.get(keyOf((cell(last.x) + i), (cell(last.z) + j))) ?? []) {
      const p = o.road.places[o.i];
      if (o.road !== road && !on.some((b) => b.road === o.road) && Math.hypot(p.x - last.x, p.z - last.z) < SAME) next.push(o);
    }
    let isDown = false;
    for (const o of next) for (const w of WAYS) if (o.road.places[o.i + w] && over(o.road, o.i, w, y0, far, until, hangs, [...on])) isDown = true;
    return isDown;
  };
  const down = (road: Road, i: number, way: 1 | -1, { y: y0 }: RoadPlace, gone: number) => BANK.falls.some((falls) => over(road, i, way, y0, gone, (p, far, land) => (far > BANK.far || p.on === ON.deck ? null : far && land >= y0 - falls * far ? land : undefined), false, []));
  const across = (road: Road, i: number, way: 1 | -1, { x, z, y: y0 }: RoadPlace, gone: number) => over(road, i, way, y0, gone, (p, far, _, on) => {
    if (far > SPAN.bridge) return null;
    if (p.on !== ON.deck) return undefined;
    const fits = on.length && far <= (on.every((o) => o.road.bridge) ? SPAN.bridge : SPAN.far) && Math.abs(p.y - y0) <= SPAN.step + SPAN.steep * far && Math.hypot(p.x - x, p.z - z) >= SPAN.straight * far;
    const over = (o: On[number]) => { const q = o.road.places[o.i]; return y0 + (p.y - y0) * o.far / far - ground(q.x, q.z); };
    return fits && on.every((o) => over(o) > -SPAN.step) && on.some((o) => over(o) > FALL) ? p.y : null;
  }, true, []);
  // First over the holes, as no bank goes down into one.
  for (const go of [across, down]) for (const road of roads) {
    if (!road.follows) continue;
    yield;
    const { places } = road, ends: [number, 1 | -1][] = [];
    places.forEach((p, i) => { if (p.on === ON.deck) for (const way of WAYS) if (places[i + way]?.on !== ON.deck) ends.push([i, way]); });
    for (const [i, way] of ends) {
      const { x, z, y } = places[i], next = places[i + way];
      if (decks.isRoad(x, z, y)) continue;
      if (next) { if (y - ground(next.x, next.z) > BANK.least) go(road, i + way, way, places[i], Math.abs(next.along - places[i].along)); }
      else if (y - ground(x, z) > BANK.least) {
        if (!met.size) index();
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of met.get(keyOf(cell(x) + a, cell(z) + b)) ?? []) {
          const p = o.road.places[o.i];
          if (o.road === road || p.on === ON.deck || p.on === ON.bank || Math.hypot(p.x - x, p.z - z) >= SAME) continue;
          for (const w of WAYS) if (o.road.places[o.i + w]) go(o.road, o.i, w, places[i], 0);
        }
      }
    }
  }
}

/** Streets on bridges that go on from each other's ends, as one line: the map cuts a bridge where its name, its lanes or a limit changes. */
interface Chain { parts: { road: Road; /** Against its own way. */ back: boolean }[]; /** Whether another street, on no bridge, is at its first and last place. */ joins: [boolean, boolean] }
/** The next street of a line goes on within about 35 degrees. */
const STRAIGHT = 0.82;

/** The bridges' streets as lines, the longest first: a short one between two levels is known by the one that it joins. */
function chainsOf(roads: readonly Road[]): Chain[] {
  interface Side { road: Road; /** At its last place. */ last: boolean; out: [number, number] }
  const ends = new Map<number, Side[]>(), plain = new Map<number, XZ[]>(), cell = (v: number) => Math.floor(v / SAME) % 32768;
  const near = <T>(all: Map<number, T[]>, x: number, z: number) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => all.get(keyOf(cell(x) + i, cell(z) + j)) ?? []));
  const put = <T>(all: Map<number, T[]>, { x, z }: XZ, what: T) => { const k = keyOf(cell(x), cell(z)), list = all.get(k); if (list) list.push(what); else all.set(k, [what]); };
  for (const road of roads) if (road.bridge) {
    const { places } = road, n = places.length - 1;
    for (const last of [false, true]) {
      const p = places[last ? n : 0], q = places[last ? Math.max(0, n - 2) : Math.min(n, 2)], far = Math.hypot(p.x - q.x, p.z - q.z) || 1;
      put(ends, p, { road, last, out: [(p.x - q.x) / far, (p.z - q.z) / far] });
    }
  }
  if (!ends.size) return [];
  for (const road of roads) if (!road.bridge) for (const [x, z] of road.corners) if (near(ends, x, z).length) put(plain, { x, z }, { x, z });
  const at = ({ road, last }: Side) => road.places[last ? road.places.length - 1 : 0], next = new Map<Road, [Side?, Side?]>();
  for (const sides of ends.values()) for (const one of sides) {
    const p = at(one), pairs = near(ends, p.x, p.z).filter((o) => o.road !== one.road && Math.hypot(at(o).x - p.x, at(o).z - p.z) < SAME);
    const turn = (a: Side, b: Side) => -a.out[0] * b.out[0] - a.out[1] * b.out[1], best = (a: Side, of: Side[]) => of.reduce<Side | undefined>((m, o) => (turn(a, o) > Math.max(STRAIGHT, m ? turn(a, m) : 0) ? o : m), undefined);
    const other = best(one, pairs);
    // Each is the other's straightest.
    if (!other || best(other, [one, ...pairs.filter((o) => o.road !== other.road)])?.road !== one.road) continue;
    const mine = next.get(one.road) ?? [];
    mine[one.last ? 1 : 0] = other;
    next.set(one.road, mine);
  }
  const done = new Set<Road>(), out: Chain[] = [];
  for (const road of roads) {
    if (!road.bridge || done.has(road)) continue;
    done.add(road);
    const parts: Chain['parts'] = [{ road, back: false }];
    for (const ahead of [true, false]) for (let side = next.get(road)?.[ahead ? 1 : 0]; side && !done.has(side.road); side = next.get(side.road)?.[side.last ? 0 : 1]) {
      done.add(side.road);
      if (ahead) parts.push({ road: side.road, back: side.last }); else parts.unshift({ road: side.road, back: !side.last });
    }
    const joins = ([first, last]: Chain['parts'][number][]) => [[first, false] as const, [last, true] as const].map(([{ road: r, back }, end]) => {
      const p = r.places[back === end ? 0 : r.places.length - 1];
      return near(plain, p.x, p.z).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < SAME);
    }) as [boolean, boolean];
    out.push({ parts, joins: joins([parts[0], parts[parts.length - 1]]) });
  }
  const long = ({ parts }: Chain) => parts.reduce((sum, { road: { places } }) => sum + places[places.length - 1].along, 0);
  return out.map((c) => [c, long(c)] as const).sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
interface XZ { x: number; z: number }

/**
 * What a metre of a bridge's street costs on each thing, for the whole line to take the way that costs least: nothing on a deck under its middle; on one that only begins beside
 * it, for each metre that it is off, as the map's line runs along a deck's edge at times; on the ground; on nothing at all, and on nothing under a higher deck, where no scan saw
 * its own. And once: for each metre that it climbs more than `steep` a metre, and for each metre that it is off where it meets another bridge's street, or the ground at a street's.
 */
const COST = { beside: 0.1, ground: 0.95, nothing: 1, hidden: 0.5, climb: 3, steep: 0.08, meets: 5, lands: 1, most: 20 };
/** A deck is looked for so far beside a street's middle where there is none under it, m. */
const OFF = [2.5, 5];
/** Where nothing was under it for a while, the next deck is no more than this off, m. */
const BLIND = 6;
interface State { y: number; on: RoadPlace['on']; cost: number; /** So far on nothing, m. */ gone: number; from?: State }

/** Says what each place of a line of bridges lies on: the way from its one end to the other that costs least. */
function* followChain({ parts, joins }: Chain, decks: DeckTops, ground: (x: number, z: number) => number, highAt: (x: number, z: number) => number | undefined): Generator<undefined, void> {
  const line = parts.flatMap(({ road: { places }, back }) => (back ? [...places].reverse() : places)), n = line.length;
  const under = line.map(({ x, z }) => decks.at(x, z));
  if (!under.some((l) => l.length)) return;
  const levels = line.map(({ x, z }, i): { y: number; off: number }[] => {
    const found = under[i].map((y) => ({ y, off: 0 })), a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], far = Math.hypot(b.x - a.x, b.z - a.z) || 1, ex = -(b.z - a.z) / far, ez = (b.x - a.x) / far;
    for (const off of OFF) for (const side of WAYS) for (const y of decks.at(x + side * off * ex, z + side * off * ez)) if (!found.some((f) => Math.abs(f.y - y) < ONE / 2)) found.push({ y, off });
    return found;
  });
  let states: State[] = [];
  const isEnd = (i: number) => (i === 0 && joins[0]) || (i === n - 1 && joins[1]);
  for (let i = 0; i < n; i++) {
    const { x, z } = line[i], land = ground(x, z), d = i ? Math.hypot(x - line[i - 1].x, z - line[i - 1].z) : 0, met = i && i < n - 1 ? undefined : highAt(x, z), now: State[] = [];
    const reach = (y: number, on: RoadPlace['on'], each: number, once: number) => {
      let best: State | undefined;
      if (!i) best = { y, on, cost: once, gone: 0 };
      for (const s of states) {
        const rise = s.y === s.y ? Math.abs(y - s.y) : 0, blind = s.on === ON.nothing, may = Math.min(blind && on === ON.deck ? BLIND : CLIMB.most, CLIMB.step + CLIMB.blind * (s.gone + d));
        if (rise > may && !(on === ON.ground && s.on === ON.ground)) continue;
        const cost = s.cost + each * d + once + (on === ON.ground && s.on === ON.ground ? 0 : COST.climb * Math.max(0, rise - COST.steep * (s.gone + d)));
        if (!best || cost < best.cost) best = { y, on, cost, gone: 0, from: s };
      }
      if (best) now.push(best);
    };
    const least = isEnd(i) ? Math.min(...levels[i].map((l) => Math.abs(l.y - land))) : 0;
    if (met !== undefined && !levels[i].some((l) => Math.abs(l.y - met) < ONE / 2)) levels[i].push({ y: met, off: OFF[0] }); // the other's deck
    const off = (y: number) => (met !== undefined ? Math.min(COST.most, COST.meets * Math.max(0, Math.abs(y - met) - ONE / 3)) : isEnd(i) ? Math.min(COST.most / 3, COST.lands * Math.max(0, Math.abs(y - land) - least)) : 0);
    for (const l of levels[i]) if (l.y >= land) reach(l.y, ON.deck, COST.beside * l.off, off(l.y));
    reach(land, ON.ground, COST.ground, off(land));
    // On nothing: as high as it was, one for each height that it may have come from.
    const none = (i === 0 || i === n - 1) && levels[i].length ? COST.most / 2 : 0;
    const gone = (s: State): State => ({ y: s.y, on: ON.nothing, gone: s.gone + d, from: s, cost: s.cost + none + d * (levels[i].some((l) => l.y > s.y + ONE) ? COST.hidden : COST.nothing) });
    if (!i) now.push({ y: NaN, on: ON.nothing, cost: none, gone: 0 });
    for (const s of states.map(gone).sort((a, b) => a.cost - b.cost)) if (!now.some((o) => o.on === ON.nothing && (Math.abs(o.y - s.y) < 0.5 || (o.y !== o.y && s.y !== s.y)))) now.push(s);
    states = now;
    if (i % 32 === 31) yield;
  }
  const way: State[] = [];
  for (let s: State | undefined = states.reduce((a, b) => (b.cost < a.cost ? b : a)); s; s = s.from) way.push(s);
  way.reverse();
  let from = 0;
  for (const { road, back } of parts) {
    const all = way.slice(from, from += road.places.length);
    if (back) all.reverse();
    if (!all.some((s) => s.on === ON.deck)) continue;
    road.places = road.places.map((p, i) => ({ ...p, y: all[i].y, on: all[i].on }));
    road.follows = true;
  }
}

/** A street on no bridge, from a place where its height is known, or from its beginning on the ground. Whether a deck has any of it. */
function follow(road: Road, decks: DeckTops, ground: (x: number, z: number) => number, known?: { at: number; y: number }): boolean {
  const { places } = road, levels = places.map(({ x, z }) => decks.at(x, z)), to = places.slice();
  if (!levels.some((l) => l.length)) return false;
  const lands = places.map(({ x, z }) => ground(x, z));
  /** Gives how many places are on a deck. */
  const walk = (from: number, way: 1 | -1, y: number) => {
    let decked = 0;
    for (let i = from; i >= 0 && i < places.length; i += way) {
      const may = Math.min(CLIMB.most, CLIMB.step + CLIMB.blind * (i === from ? 0 : Math.abs(places[i].along - places[i - way].along))), deck = levels[i].find((l) => Math.abs(l - y) <= may && l >= lands[i]);
      if (deck !== undefined) decked++;
      y = deck ?? lands[i];
      to[i] = { ...places[i], y, on: deck === undefined ? ON.ground : ON.deck };
    }
    return decked;
  };
  if (!(walk(known?.at ?? 0, 1, known?.y ?? lands[0]) + walk(known?.at ?? 0, -1, known?.y ?? lands[0]))) return false;
  road.places = to;
  return road.follows = true;
}
