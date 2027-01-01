// The bridges that are models of the library (packages/core/src/data/models): where each stands, and what the cities' other sources have there,
// which is left out: of the laser scans (scanBuildings.ts) and of the city's own models (bostonModels.ts). The roads on to them stay those sources'.
import type { Measured } from './bridgeHeights.ts';
import type { CityPart } from './cityTiles.ts';
import { libraryModel, modelParts } from './libraryModel.ts';
import { type CityId, geoToLocal, localToGeo, tileBounds, type TileKey } from './simCore.ts';
import type { Levelled } from './terrain.ts';

type Point = readonly [x: number, z: number];
type Triangle = readonly [number, number, number];
/** A road's middle, m in the model's axes, and how far to each side of it. over: only what is higher than this, m from the sea. */
interface Strip { line: readonly Point[]; half: number; over?: number }
interface LibraryBridge {
  model: string;
  city: CityId;
  /** Where the model's middle is, and where its front (z) looks, degrees clockwise from north. */
  lat: number;
  lon: number;
  heading: number;
  /** What of it the other sources leave out. */
  instead: readonly Strip[];
  /** The city's own model of it, by its name there. */
  of?: string;
  /** Where that has a road at another height than the library's, and no scan says so (bridgeHeights.ts): m in the model's axes, how much higher the road is in truth, and its height in the city's model, m from the sea. */
  meets?: readonly (readonly [x: number, z: number, off: number, deck: number])[];
  /** Where its road goes on to the ground, or lies on it: discs of ground as high as this, m in the model's axes and from the sea. */
  banks?: readonly (readonly [x: number, z: number, height: number])[];
}

const along = (from: number, to: number, x = 0): Point[] => [[x, from], [x, to]];

const LIBRARY_BRIDGES: readonly LibraryBridge[] = [
  { model: 'goldenGateBridge', city: 'sanfrancisco', lat: 37.819766, lon: -122.478551, heading: -5.3027, instead: [{ line: along(-1103, 993), half: 24 }] },
  // The two viaducts that join it to US 101, their heights and lines in its own axes. The southern one's model has the plaza's overpass too, which no scan has.
  {
    model: 'goldenGateSouthApproach', city: 'sanfrancisco', lat: 37.819766, lon: -122.478551, heading: -5.3027,
    instead: [{ half: 22, line: [[0, -1103], [0, -1105.4], [0.6, -1139.5], [3.7, -1170.7], [9.5, -1199.9], [18.9, -1229.7], [31.7, -1258.9], [48.5, -1290.2], [62.9, -1316], [71, -1330]] }],
    banks: [[226, -1563, 55.57], [237, -1556, 55.57], [249, -1548, 55.57]],
  },
  {
    model: 'goldenGateNorthApproach', city: 'sanfrancisco', lat: 37.819766, lon: -122.478551, heading: -5.3027,
    instead: [{ half: 24, line: [[0, 993], [0, 1160], [-1.3, 1213.3], [-4.4, 1253.4], [-8.7, 1280], [-15.3, 1305.3], [-24.2, 1330.8], [-35.5, 1357], [-46.9, 1379.4], [-59, 1400], [-80, 1424], [-93, 1437], [-107, 1451.5], [-121, 1466], [-128, 1473]] }],
    banks: [[-127, 1477, 75.97], [-72, 1422, 74.28], [-84, 1433, 74.67], [-97, 1447, 75.05]],
  },
  { model: 'bayBridge', city: 'sanfrancisco', lat: 37.798176, lon: -122.377851, heading: 40.38, instead: [{ line: along(-1436.5, 1436.5), half: 14 }] },
  {
    // Its two roads end 30 m from each other, askew. The scan's go on from under them, a metre in.
    model: 'bayBridgeEast', city: 'sanfrancisco', lat: 37.815264, lon: -122.358486, heading: 54.42, instead: [
      { half: 46, line: [[4, -190], [4, 400], [10.5, 500], [23.5, 600], [47.5, 700], [84.5, 800], [128.5, 900], [177.5, 1000], [891, 2500], [917, 2550]] },
      { half: 23, line: [[907, 2550], [907, 2576]] },
      { half: 32, line: [[956, 2529], [956, 2589]] },
    ],
  },
  {
    model: 'tobinBridge', city: 'boston', lat: 42.384883, lon: -71.04757, heading: 33.56, of: 'Tobin-Bridge',
    instead: [{ half: 18, line: [[0, 232.3], [0, -800], [-1, -900], [-6, -1000], [-13.5, -1100], [-24, -1200], [-37, -1300], [-52, -1400], [-69, -1500], [-85, -1590]] }],
  },
  {
    // Ramps go through under its north end. The scan has nothing of the eastern road at its south end.
    model: 'zakimBridge', city: 'boston', lat: 42.368722, lon: -71.06322, heading: 139.85, of: 'Leonard-P-Zakim-Bunker-Hill-Bridge',
    instead: [{ line: along(-218, -140, -8.5), half: 34, over: 14 }, { line: along(-140, 218, -8.5), half: 34 }],
    meets: [[-35, 219, -8.6, 13.6]],
  },
  {
    // The railway climbs off it before its east end, from where it is as high as the road: that is the city's.
    model: 'longfellowBridge', city: 'boston', lat: 42.361513, lon: -71.075407, heading: 95.95, of: 'Longfellow-Bridge',
    instead: [{ line: along(-281, 152), half: 24 }, ...[-1, 1].flatMap((side) => [{ line: along(152, 225, side * 14.5), half: 9.5 }, { line: along(225, 281, side * 15.75), half: 8.25 }])],
  },
  { model: 'arlingtonMemorialBridge', city: 'washington', lat: 38.887324, lon: -77.055552, heading: 65.12, instead: [{ line: along(-327, 327), half: 16 }] },
  { model: 'keyBridge', city: 'washington', lat: 38.902441, lon: -77.069838, heading: 19.97, instead: [{ line: along(-264.5, 264.5), half: 16 }] },
  // Over the scan's deck, which is the road in it: the truss of the railway's swing span, whose top the scan has as a roof (scannedDecks.ts).
  { model: 'longBridgeSwingSpan', city: 'washington', lat: 38.873543, lon: -77.039513, heading: 33.97, instead: [] },
  { model: 'tillmanBridge', city: 'hooverdam', lat: 36.012523, lon: -114.741349, heading: 120.17, instead: [{ line: along(-348, 243), half: 14 }] },
];

/** How far past its ends a bridge can still be of use to a tile, m. */
const BESIDE = 700;
const made = new Map<string, CityPart[]>();
/** The library's bridges of a city that a tile meets. */
export function* libraryBridges(city: CityId, tile: TileKey): Generator<CityPart> {
  const b = tileBounds(tile);
  for (const bridge of LIBRARY_BRIDGES) {
    if (bridge.city !== city) continue;
    const { lat, lon, heading, model, instead } = bridge, place = { lat, lon, elevation: 0 };
    const reach = BESIDE + Math.max(0, ...instead.flatMap(({ line }) => line.map(([x, z]) => Math.hypot(x, z))));
    const [west, south] = geoToLocal(place, b.south, b.west), [east, north] = geoToLocal(place, b.north, b.east);
    if (west > reach || east < -reach || south > reach || north < -reach) continue;
    let parts = made.get(model);
    if (!parts) made.set(model, parts = modelParts(libraryModel(model), { place, bridge: true, heading: heading * Math.PI / 180, lot: 1 }));
    yield* parts;
  }
}

/** The strip in four-cornered pieces, in the model's axes, their corners the same way round. */
function pieces({ line, half }: Strip): Point[][] {
  const way = (i: number): Point => { const [a, b] = [line[i], line[i + 1]], far = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / far, (b[1] - a[1]) / far]; };
  const sides = line.map(([x, z], i): [Point, Point] => {
    const [u, v] = [way(Math.max(0, i - 1)), way(Math.min(line.length - 2, i))], wide = half / (1 + u[0] * v[0] + u[1] * v[1]), [e, n] = [(u[1] + v[1]) * wide, (u[0] + v[0]) * wide];
    return [[x + e, z - n], [x - e, z + n]];
  });
  return sides.slice(1).map(([right, left], i) => [sides[i][0], right, left, sides[i][1]]);
}

/** How wide a bank's disc is, and as far again to the ground beside it, m. */
const BANK = { radius: 12, blend: 12 };
/** The level ground at the ends of the library's bridges. */
export const BRIDGE_GROUND: readonly Levelled[] = LIBRARY_BRIDGES.flatMap(({ lat, lon, heading, banks = [] }) => banks.map(([x, z, height]) => {
  const sin = Math.sin(heading * Math.PI / 180), cos = Math.cos(heading * Math.PI / 180), at = localToGeo({ lat, lon, elevation: 0 }, x * cos + z * sin, z * cos - x * sin);
  return { lat: at[0], lon: at[1], height, ...BANK };
}));

/** What a scan leaves out, m east and north of a place: all that is under or over the library's bridges near it. */
export const bridgeOutlines = (from: { lat: number; lon: number }): Point[][] => LIBRARY_BRIDGES.flatMap(({ lat, lon, heading, instead }) => {
  const [east, north] = geoToLocal({ ...from, elevation: 0 }, lat, lon), sin = Math.sin(heading * Math.PI / 180), cos = Math.cos(heading * Math.PI / 180);
  return instead.flatMap(pieces).map((ring) => ring.map(([x, z]): Point => [x * cos + z * sin + east, z * cos - x * sin + north]));
});

/** The library's bridge that a model of the city's is of. */
export const bridgeOf = (name: string | null | undefined) => LIBRARY_BRIDGES.find(({ of }) => of && of === name);

/** Its roads that `meets` tells of, as measured ones: m east and north of a place. */
export function meetingRoads({ lat, lon, heading, meets = [] }: LibraryBridge, from: { lat: number; lon: number }): Measured {
  const [east, north] = geoToLocal({ ...from, elevation: 0 }, lat, lon), sin = Math.sin(heading * Math.PI / 180), cos = Math.cos(heading * Math.PI / 180);
  return meets.map(([x, z, off, deck]) => [x * cos + z * sin + east, z * cos - x * sin + north, off, deck]);
}

/**
 * What is left of a city's own model beside the library's: its triangles, cut where that begins. points: m east of the library's middle, up
 * and north. Corners after the given ones are between two (`added`: how much of the way from the first to the second).
 */
export function besideBridge({ heading, instead }: LibraryBridge, points: readonly (readonly [number, number, number])[], triangles: readonly Triangle[]) {
  const sin = Math.sin(heading * Math.PI / 180), cos = Math.cos(heading * Math.PI / 180);
  const at = points.map(([e, y, n]) => [e * cos - n * sin, y, e * sin + n * cos]), added: [number, number, number][] = [];
  let left: Triangle[] = [...triangles];
  for (const strip of instead) for (const ring of pieces(strip)) {
    const sides = ring.map((a, i) => { const b = ring[(i + 1) % 4], cuts = new Map<string, number>(); return { off: (p: number) => (b[0] - a[0]) * (at[p][2] - a[1]) - (b[1] - a[1]) * (at[p][0] - a[0]), cuts }; });
    /** Which side of an edge the ring itself is on. */
    const turn = Math.sign((ring[1][0] - ring[0][0]) * (ring[2][1] - ring[0][1]) - (ring[1][1] - ring[0][1]) * (ring[2][0] - ring[0][0]));
    left = left.flatMap((triangle): Triangle[] => {
      let inside: number[] = [...triangle];
      const out: number[][] = [];
      for (const { off, cuts } of sides) {
        const part: [number[], number[]] = [[], []], d = inside.map((p) => off(p) * turn);
        inside.forEach((p, i) => {
          const j = (i + 1) % inside.length, q = inside[j];
          if (d[i] >= 0) part[0].push(p);
          if (d[i] <= 0) part[1].push(p);
          if (d[i] * d[j] >= 0) return;
          const [a, b, share] = p < q ? [p, q, d[i] / (d[i] - d[j])] : [q, p, d[j] / (d[j] - d[i])], key = `${a},${b}`;
          let cut = cuts.get(key);
          if (cut === undefined) {
            cuts.set(key, cut = at.length);
            at.push([0, 1, 2].map((k) => at[a][k] + (at[b][k] - at[a][k]) * share));
            added.push([a, b, share]);
          }
          part[0].push(cut);
          part[1].push(cut);
        });
        if (part[0].length < 3) return [triangle];
        if (part[1].length > 2 && d.some((v) => v < 0)) out.push(part[1]);
        if (!d.some((v) => v > 0)) return [triangle];
        inside = part[0];
      }
      if (strip.over !== undefined && inside.reduce((sum, p) => sum + at[p][1], 0) / inside.length < strip.over) return [triangle];
      return out.flatMap((ps) => ps.slice(2).map((p, i): Triangle => [ps[0], ps[i + 1], p]));
    });
  }
  return { triangles: left, added };
}
