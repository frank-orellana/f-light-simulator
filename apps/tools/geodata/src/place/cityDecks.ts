// The bridge decks that a city's own model and our plans (scans/) lack, out of the laser scans that mark theirs (class 17): for every city of
// cityScans.ts by one rule. Ours stand first: a scan's deck ends where one of ours begins, at its height. For cities.ts.
import { overlaps, scansOf } from './cityScans.ts';
import type { CityPart, CityReader } from './cityTiles.ts';
import type { Look } from './cityWalls.ts';
import { bridgeOutlines } from './libraryBridges.ts';
import { mark, type ScanGrid } from './lidar.ts';
import { compact } from './scannedBlocks.ts';
import { clearDecks, deckParts, leaveOut } from './scannedDecks.ts';
import type { Detail } from './scannedRoofs.ts';
import { scannedBuildings, solidOf } from './scanned.ts';
import { MARK, readSeen, type Frame, type Seen } from './scanSeen.ts';
import { geoToLocal, localToGeo, tileBounds, tileRect, type CityId, type TileKey } from './simCore.ts';
import { heights } from './solid.ts';
import { triangulate } from './triangulate.ts';
import { within } from './unmarkedRoofs.ts';

/** A tile is looked at this far over its edge, m. */
const OVER = 30;
/** A tile with its edge in cells of 1 m: every tool that looks at a city's tiles asks for the same, so that its scan is read once. */
export function frameOf(tile: TileKey): Frame {
  const b = tileBounds(tile), origin = { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2, elevation: 0 };
  const r = tileRect(origin, tile), x0 = Math.floor(r.x0) - OVER, z0 = Math.floor(r.z0) - OVER;
  return { origin, x0, z0, width: Math.ceil(r.x1) + OVER - x0, height: Math.ceil(r.z1) + OVER - z0, cell: 1 };
}

const RULE = {
  /** A deck this much over one of ours is another, m: a road fits between them. */
  over: 5,
  /** How far apart the points of one deck lie at most, m; the slot between two roads is as wide. */
  near: 1,
  /** What is left beside ours is its edge, if it is narrower than this, and anything narrower than `least` is a wall, a pipe or a sign, m. */
  beside: 9, least: 3,
  /** It lies under ours by so much where they meet, so that no gap shows and the two do not flicker; and comes to its own height within `blend`, m. Ours is another road
   * beside it if it is further off than `same`, m. */
  under: 0.05, blend: 25, same: 1.5,
};

/** The decks of a scan's grid that `ours` (the heights of our bridges, NaN: none) lacks, in place of its `top`. off: where none is wanted, whatever its height. */
export function lackingDecks({ width: W, height: H, top, marks }: Pick<Seen, 'width' | 'height' | 'top' | 'marks'>, ours: Float32Array, off?: Uint8Array): Float32Array {
  const deck = top.map((y, o) => (marks[o] & MARK.deck ? Math.round(10 * y) / 10 : NaN)), has = (o: number) => deck[o] === deck[o];
  const is = () => Uint8Array.from(deck, (_, o) => (has(o) ? 1 : 0));
  // Cells between its points too, but no wider than it is.
  clearDecks(deck, W, H, within(within(is(), 1, W, H, RULE.near), 0, W, H, RULE.near).map((v) => 1 - v), undefined, RULE.near);
  const taken = ours.map((y, o) => (off?.[o] || deck[o] - y < RULE.over ? 1 : 0)) as unknown as Uint8Array, whole = deck.slice();
  leaveOut(deck, W, H, Uint8Array.from(taken), RULE.beside);
  const core = within(within(is(), 0, W, H, RULE.least / 2).map((v) => 1 - v), 1, W, H, RULE.least / 2);
  for (let o = 0; o < deck.length; o++) if (!core[o]) deck[o] = NaN;

  // From where it meets ours: how much higher ours is there, less and less along the deck.
  const from = new Float32Array(W * H).fill(NaN), far = new Float32Array(W * H), edge: number[] = [], beside = (o: number) => [o % W ? o - 1 : -1, o % W < W - 1 ? o + 1 : -1, o - W, o + W < W * H ? o + W : -1].filter((q) => q >= 0);
  for (let o = 0; o < deck.length; o++) if (has(o)) {
    const by = beside(o).filter((q) => taken[q] && !has(q) && Math.abs(ours[q] - whole[o]) < RULE.same);
    if (by.length) { from[o] = by.reduce((sum, q) => sum + ours[q], 0) / by.length - whole[o] - RULE.under; edge.push(o); }
  }
  const met = new Map(edge.flatMap((o) => beside(o).filter((q) => taken[q] && Math.abs(ours[q] - whole[o]) < RULE.same).map((q) => [q, ours[q] - RULE.under] as const)));
  for (let n = 0; n < edge.length; n++) for (const q of beside(edge[n])) if (has(q) && from[q] !== from[q] && far[edge[n]] < RULE.blend) { from[q] = from[edge[n]]; far[q] = far[edge[n]] + 1; edge.push(q); }
  for (const o of edge) deck[o] += from[o] * (1 - far[o] / RULE.blend);
  for (const [q, y] of met) deck[q] = y; // a metre on, under ours
  return deck;
}

/** What the scans saw of a tile, the newest first; an older one where those before it saw nothing in a block of BLIND m. */
const BLIND = 20;
async function seenOf(tile: TileKey, city: CityId, frame: Frame): Promise<Seen | undefined> {
  let all: Seen | undefined;
  for (const { scan } of await scansOf(tileBounds(tile), city)) {
    if (scan.some(overlaps)) continue;
    const one = await readSeen(scan, frame), { width: W, height: H } = frame;
    if (!all) { all = one; } else for (let v = 0; v < H; v += BLIND) for (let u = 0; u < W; u += BLIND) {
      const cells: number[] = [];
      for (let j = v; j < Math.min(H, v + BLIND); j++) for (let i = u; i < Math.min(W, u + BLIND); i++) cells.push(j * W + i);
      if (cells.some((o) => all!.hits[o] || all!.high[o] === all!.high[o])) continue;
      for (const o of cells) for (const k of ['high', 'top', 'sum', 'hits', 'above', 'through', 'marks'] as const) all[k][o] = one[k][o];
    }
    if (blindShare(all) < 0.02) break;
  }
  return all;
}
const blindShare = ({ width: W, height: H, high, hits }: Seen) => {
  let blind = 0, blocks = 0;
  for (let v = 0; v + BLIND <= H; v += BLIND) for (let u = 0; u + BLIND <= W; u += BLIND) {
    blocks++;
    let any = false;
    for (let j = v; j < v + BLIND && !any; j++) for (let o = j * W + u; o < j * W + u + BLIND; o++) if (hits[o] || high[o] === high[o]) { any = true; break; }
    if (!any) blind++;
  }
  return blind / blocks;
};

/** As the decks of our plans. */
const LOOK: Look = { facade: 'plain', wall: [184, 180, 171], roof: [146, 144, 140] };
/** As one sees it from 300 m: half the triangles of a roof looked at more closely, and the road no further off. fine: how far fewer triangles may be from those, m. */
const DETAIL: { detail?: Detail; fine?: number } = { detail: { fit: 0.5, least: 150, same: 0.4, level: 0.02, edge: 1.2 }, fine: 0.2 };
/** The side of the blocks that decks are cut into, m. */
const BLOCK = 300;
/** The decks that a tile lacks beside those of `own` (its bridges from every other source) and our plans' (a CityReader). look: as those beside them. */
export const lackingDecksOf = (city: CityId, own: CityReader, look = LOOK, { detail, fine } = DETAIL): CityReader => async function* (tile) {
  const frame = frameOf(tile), { origin, x0, z0, width: W, height: H, cell } = frame, seen = await seenOf(tile, city, frame);
  if (!seen?.marks.some((m) => m & MARK.deck)) return;
  const faces: [number, number, number][][] = [], add = ({ solid, centre }: Pick<CityPart, 'solid' | 'centre'>) => {
    const [x, z] = geoToLocal(origin, centre.lat, centre.lon);
    for (const t of solid.triangles) faces.push(t.map((i) => { const p = solid.points[i]; return [p[0] + x, p[1], p[2] + z]; }));
  };
  for await (const part of own(tile)) if (part.bridge) add(part);
  for (const s of scannedBuildings()) {
    if (!s.bridge) continue;
    const [x, z] = geoToLocal(origin, s.lat, s.lon);
    if (Math.abs(x) < W && Math.abs(z) < H) add({ solid: solidOf(s), centre: { ...s, elevation: 0 } });
  }
  const off = mark(bridgeOutlines(origin).map((ring) => ring.map(([x, z]) => [(x - x0) / cell, (z - z0) / cell] as const)), W, H);
  const grid: ScanGrid = { ...seen, top: lackingDecks(seen, heights(faces, x0, z0, W, H, cell), off), latAt: (z) => localToGeo(origin, 0, z)[0], lonAt: (x) => localToGeo(origin, x, 0)[1] };
  const r = tileRect(origin, tile), across = Math.ceil((r.x1 - r.x0) / BLOCK) + 1;
  // A metre over its edge, as the next tile's cells are not quite these.
  const parts = deckParts(grid, { detail }, { west: x0, south: z0 }, triangulate, (x, z) => {
    const east = x + x0 - r.x0, north = z + z0 - r.z0;
    return east < -1 || north < -1 || east > r.x1 - r.x0 + 1 || north > r.z1 - r.z0 + 1 ? undefined : Math.floor(Math.max(0, north) / BLOCK) * across + Math.floor(Math.max(0, east) / BLOCK);
  });
  for (const { x, z, solid } of parts) {
    const [lat, lon] = localToGeo(origin, Math.min(r.x1 - 0.5, Math.max(r.x0 + 0.5, x + x0)), Math.min(r.z1 - 0.5, Math.max(r.z0 + 0.5, z + z0))), [cx, cz] = geoToLocal(origin, lat, lon);
    const moved = compact(solid);
    yield { solid: { ...moved, points: moved.points.map(([a, y, b]) => [a + x + x0 - cx, y, b + z + z0 - cz]) }, centre: { lat, lon, elevation: 0 }, lot: 0, look: () => look, error: 1, fine, bridge: true };
  }
};
