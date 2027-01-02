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
export interface RoadPlace { x: number; z: number; /** How far along the line, m. */ along: number; y: number; on: 0 | 1 | 2 | 3 }
/**
 * Our ground is coarser than a bridge's end, and dips there: the road goes on over the dip, from the deck's edge to where the ground has come up to a line that falls by
 * so much a metre, or if it does not by so much more, no further off than `far`, where its edge is more than `least` over the ground, m. Further off, there is a deck missing.
 */
const BANK = { falls: [0.08, 0.15], far: 45, least: 0.03 };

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
 * Says of each place of these streets what it lies on and how high. A street that the map has on a bridge begins where a deck is, if it can where there is
 * only one, and is followed from there both ways: to what is as high as it was, a deck or else the ground. So a ramp under another bridge stays under it,
 * and with its own deck missing there it is nowhere. One that goes on from the end of such a street is followed from there, as decks go on past what the map
 * calls a bridge. Any other is on the ground, and goes on onto a deck that begins at its height.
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
  for (const road of roads) if (road.bridge) {
    if (follow(road, decks, ground)) meet(road);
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
/** The banks from the decks' ends to the ground (BANK), onto the lines that go on from there too. A bridge with a road of its own needs none: the ground at its ends is made level with it (geodata libraryBridges.ts). */
function* bank(roads: readonly Road[], decks: DeckTops, ground: (x: number, z: number) => number): Generator<undefined, void> {
  const cell = (v: number) => Math.floor(v / SAME) % 32768, met = new Map<number, { road: Road; i: number }[]>();
  const index = () => {
    for (const road of roads) for (const [x, z] of road.corners) {
      const i = road.places.findIndex((p) => p.x === x && p.z === z), k = keyOf(cell(x), cell(z)), list = met.get(k);
      if (list) list.push({ road, i }); else met.set(k, [{ road, i }]);
    }
  };
  /** From a deck's end (y0) on from place i, `gone` m from it: the places on the way, if the ground comes up to it. */
  const over = (road: Road, from: number, way: 1 | -1, y0: number, gone: number, falls: number, on: { road: Road; i: number; far: number }[]): boolean => {
    const { places } = road, start = places[from].along;
    for (let i = from; i >= 0 && i < places.length; i += way) {
      const p = places[i], far = gone + Math.abs(p.along - start), land = ground(p.x, p.z);
      if (far > BANK.far || p.on === ON.deck || p.on === ON.bank) return false;
      if (far && land >= y0 - falls * far) {
        for (const o of on) o.road.places[o.i] = { ...o.road.places[o.i], on: ON.bank, y: y0 + (land - y0) * o.far / far };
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
    for (const o of next) for (const w of WAYS) if (o.road.places[o.i + w] && over(o.road, o.i, w, y0, far, falls, [...on])) isDown = true;
    return isDown;
  };
  const down = (road: Road, i: number, way: 1 | -1, y0: number, gone: number) => BANK.falls.some((falls) => over(road, i, way, y0, gone, falls, []));
  for (const road of roads) {
    if (!road.follows) continue;
    yield;
    const { places } = road, ends: [number, 1 | -1][] = [];
    places.forEach((p, i) => { if (p.on === ON.deck) for (const way of WAYS) if (places[i + way]?.on !== ON.deck) ends.push([i, way]); });
    for (const [i, way] of ends) {
      const { x, z, y } = places[i], next = places[i + way];
      if (decks.isRoad(x, z, y)) continue;
      if (next) { if (y - ground(next.x, next.z) > BANK.least) down(road, i + way, way, y, Math.abs(next.along - places[i].along)); }
      else if (y - ground(x, z) > BANK.least) {
        if (!met.size) index();
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of met.get(keyOf(cell(x) + a, cell(z) + b)) ?? []) {
          const p = o.road.places[o.i];
          if (o.road === road || p.on === ON.deck || p.on === ON.bank || Math.hypot(p.x - x, p.z - z) >= SAME) continue;
          for (const w of WAYS) if (o.road.places[o.i + w]) down(o.road, o.i, w, y, 0);
        }
      }
    }
  }
}

/** One of them, from a place where its height is known, or by itself. Whether a deck has any of it. */
function follow(road: Road, decks: DeckTops, ground: (x: number, z: number) => number, known?: { at: number; y: number }): boolean {
  const { places, bridge } = road, levels = places.map(({ x, z }) => decks.at(x, z)), n = places.length;
  if (!levels.some((l) => l.length)) return false;
  const lands = places.map(({ x, z }) => ground(x, z));
  /** Gives how many places are on a deck. */
  const walk = (from: number, way: 1 | -1, y: number, to: RoadPlace[]) => {
    let blind = 0, decked = 0;
    for (let i = from; i >= 0 && i < n; i += way) {
      const gone = i === from ? 0 : Math.abs(places[i].along - places[i - way].along), may = Math.min(CLIMB.most, CLIMB.step + CLIMB.blind * (blind + gone));
      const deck = levels[i].find((l) => Math.abs(l - y) <= may && l >= lands[i]);
      if (deck !== undefined) { y = deck; blind = 0; decked++; to[i] = { ...places[i], y, on: ON.deck }; }
      else if (!bridge || Math.abs(lands[i] - y) <= may) { y = lands[i]; blind = 0; to[i] = { ...places[i], y, on: ON.ground }; }
      else { blind += gone; to[i] = { ...places[i], y, on: ON.nothing }; }
    }
    return decked;
  };
  const both = (at: number, y: number) => { const to = places.slice(); return { decked: walk(at, 1, y, to) + walk(at, -1, y, to), to }; };
  let best = known || !bridge ? both(known?.at ?? 0, known?.y ?? lands[0]) : { decked: 0, to: places };
  if (bridge) {
    // The first one may be another bridge's over it, where its own is missing: the walk that finds most decks is right.
    const seen = new Set<number>(), order = places.map((_, i) => i).filter((i) => levels[i].length).sort((a, b) => levels[a].length - levels[b].length || a - b);
    for (let tries = 0; tries < 4 && best.decked <= order.length / 2; tries++) {
      const start = order.find((i) => !seen.has(i));
      if (start === undefined) break;
      const one = both(start, levels[start][0]);
      one.to.forEach((p, i) => { if (p.on === ON.deck) seen.add(i); });
      if (one.decked > best.decked) best = one;
    }
  }
  if (!best.decked) return false;
  road.places = best.to;
  return road.follows = true;
}
