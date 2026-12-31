// The trees that cities list one by one, or that a laser scan of a city saw: where they really stand, what they
// are and how tall. A list is a few lines here (CITY_TREES); joinTrees puts its trees among those that
// land cover gives, for a place's own trees and the world's tiles alike.
import { parseCsv } from '../csv.ts';
import { tileBounds, tileName, treeBlocker, type TileKey, type TreeClearings } from './simCore.ts';
import { cached } from './tiles.ts';

/** What a list says of a tree. species: any names of it, botanical ones among them. */
export interface ListedTree {
  lat: number; lon: number; species: string;
  /** Trunk across at breast height, cm; 0: not known. */
  trunk: number;
  /** As a laser scan has it, m; it may be of the tree that stood there before. */
  scanned?: number;
  /** How far round this tree the list has every tree, m: none is made up there. */
  around: number;
  /** Seen from the air, not visited: a wide crown can have two such points. */
  aerial?: true;
  /** In a wood. */
  wood?: true;
}
export interface TreeList {
  /** Its row in defaultSources.ts. */
  source: string;
  south: number; north: number; west: number; east: number;
  /** The trees of a z14 tile. */
  read: (tile: TileKey) => Promise<ListedTree[]>;
}

const INCH = 2.54, FOOT = 0.3048;
/** Beside a street tree there may be a garden's, which the city does not list; round a park's or a scan's, every tree is known. */
const STREET = 8, PARK = 25, SCAN = 30;

/** A list that comes as one file: read once, then by tile. */
function whole(key: string, url: string, tree: (row: Record<string, string>) => ListedTree): TreeList['read'] {
  let all: Promise<ListedTree[]> | undefined;
  return async (tile) => {
    all ??= cached(key, url).then((file) => parseCsv(file.toString()).map(tree).filter((t) => t.lat && t.lon));
    all.catch(() => { all = undefined; }); // asked again next time
    const b = tileBounds(tile);
    return (await all).filter((t) => t.lat >= b.south && t.lat < b.north && t.lon >= b.west && t.lon < b.east);
  };
}

const DC = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Urban_Tree_Canopy/MapServer', DC_PAGE = 2000;
/** One layer of Washington's trees over a tile, page by page. */
async function dcTrees(tile: TileKey, layer: number, where: string, fields: string, tree: (row: Record<string, string | number | null>) => Omit<ListedTree, 'lat' | 'lon'>) {
  const b = tileBounds(tile), out: ListedTree[] = [];
  for (let from = 0; ; from += DC_PAGE) {
    const query = new URLSearchParams({
      where, outFields: fields, geometry: [b.west, b.south, b.east, b.north].join(), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
      geometryPrecision: '6', orderByFields: 'OBJECTID', resultOffset: String(from), resultRecordCount: String(DC_PAGE), f: 'json',
    });
    const page = JSON.parse((await cached(`trees/us-dc-trees/${tileName(tile)}-${layer}-${from}.json`, `${DC}/${layer}/query?${query}`)).toString()) as {
      features?: { attributes: Record<string, string | number | null>; geometry?: { x: number; y: number } }[]; exceededTransferLimit?: boolean;
    };
    for (const { attributes, geometry } of page.features ?? []) {
      // A tree on the edge comes with both tiles.
      if (geometry && geometry.y >= b.south && geometry.y < b.north && geometry.x >= b.west && geometry.x < b.east) out.push({ lat: geometry.y, lon: geometry.x, ...tree(attributes) });
    }
    if (!page.exceededTransferLimit) return out;
  }
}

export const CITY_TREES: readonly TreeList[] = [
  {
    source: 'us-ma-boston-trees', south: 42.227, north: 42.4, west: -71.192, east: -70.985,
    read: whole('trees/us-ma-boston-trees.csv',
      'https://data.boston.gov/dataset/e4c76e72-dcf1-40a0-b426-97c52214a9fe/resource/995cd80f-2489-41bf-b16b-113dba4f2797/download/bprd_trees.csv',
      (r) => ({ lat: Number(r.y_latitude), lon: Number(r.x_longitude), species: `${r.spp_bot} ${r.spp_com}`, trunk: Number(r.dbh) * INCH || 0, around: r.park ? PARK : STREET })),
  },
  {
    source: 'us-ca-sanfrancisco-trees', south: 37.7, north: 37.84, west: -122.52, east: -122.35,
    read: whole('trees/us-ca-sanfrancisco-trees.csv',
      `https://data.sf.gov/resource/tkzw-k3nq.csv?${new URLSearchParams({ $select: 'latitude,longitude,species,mapdbh', $where: 'latitude IS NOT NULL', $order: 'treeid', $limit: '1000000' })}`,
      (r) => ({ lat: Number(r.latitude), lon: Number(r.longitude), species: r.species, trunk: Number(r.mapdbh) * INCH || 0, around: STREET })),
  },
  {
    source: 'us-dc-trees', south: 38.79, north: 38.996, west: -77.12, east: -76.909,
    async read(tile) {
      const visited = await dcTrees(tile, 23, "TBOX_STAT='Plant' AND (CONDITION IS NULL OR CONDITION<>'Dead')", 'SCI_NM,DBH,MAX_CROWN_HEIGHT', (r) => ({
        species: String(r.SCI_NM ?? ''), trunk: Number(r.DBH) * INCH, scanned: Number(r.MAX_CROWN_HEIGHT) * FOOT || undefined, around: STREET,
      }));
      // From 13 ft up: what is lower is mostly bushes. Its species are guessed by the city, by what grows in such places.
      const seen = await dcTrees(tile, 11, "STATUS='estimated' AND HEIGHT>=13", 'SCIENTIFIC_NAME,DBH,HEIGHT,FOREST_PATCH_TYPE', (r) => ({
        species: String(r.SCIENTIFIC_NAME ?? ''), trunk: 0, scanned: Number(r.HEIGHT) * FOOT, around: SCAN, aerial: true,
        ...(r.FOREST_PATCH_TYPE === 'Forested Natural Area' && { wood: true as const }),
      }));
      return [...visited, ...seen];
    },
  },
];

const NO_TREE = /planting site|empty pit|stump|vacant|potential site|removed|\bshrub/i;
const CEDARS = /\b(thuja|juniperus|chamaecyparis|cupressus|hesperocyparis|calocedrus|taxodium)\b/i;
const CONIFERS = /\b(abies|araucaria|cedrus|cryptomeria|cunninghamia|larix|metasequoia|picea|pinus|pseudotsuga|sciadopitys|sequoia|sequoiadendron|taxus|tsuga)\b/i;
const RED_MAPLES = /\bacer (rubrum|x ?freemanii)/i;
/** Flowering trees and the like, and palms, whose thick trunk says nothing of their height (drawn round: we have no palm). */
const SMALL = /\b(acer palmatum|amelanchier|callistemon|cercis|cornus|corymbia ficifolia|cotinus|crataegus|lagerstroemia|malus|metrosideros|pittosporum|prunus|syringa|archontophoenix|brahea|chamaerops|cordyline|dracaena|palm|phoenix|syagrus|trachycarpus|washingtonia|yucca)\b/i;

/** Which of our species (TREE_SPECIES) a tree is planted as; undefined: no tree. */
export function treeKind(species: string): number | undefined {
  if (NO_TREE.test(species)) return undefined;
  return CEDARS.test(species) ? 3 : CONIFERS.test(species) ? 1 : RED_MAPLES.test(species) ? 2 : 0;
}

/** The small ones grow no taller than this in a street, m. */
const SMALL_TOP = 8;
/** A trunk where the list has none, cm; one thicker than the other is a slip of the pen (San Francisco has magnolias of 100 inches in its pavements: 10.0). */
const USUAL_TRUNK = 15, THICKEST = 150;
/**
 * How tall a tree is, m. By its trunk: fitted to the middle heights of 8,000 of Washington's street trees that have both a measured
 * trunk and a scanned crown (20 cm: 7.4 m, 48: 14.2, 100: 22.7; cherries and their like stay at 7 to 8). A scan is
 * taken only near that, where the trunk is known: over a sapling it has the crown of the tree before it, or of the next one.
 */
export function treeHeight({ species, trunk: listed, scanned }: Pick<ListedTree, 'species' | 'trunk' | 'scanned'>): number {
  const trunk = listed <= THICKEST ? listed : 0;
  const grown = 1.5 + 0.545 * (trunk || USUAL_TRUNK) ** 0.795, usual = SMALL.test(species) ? Math.min(SMALL_TOP, grown) : grown;
  const height = !scanned ? usual : trunk ? Math.min(1.5 * usual, Math.max(0.6 * usual, scanned)) : scanned;
  return Math.min(35, Math.max(2.5, height));
}

/** A listed tree in metres, x east and z north. */
export interface StandingTree { x: number; z: number; height: number; kind: number; seed: number }
type Spot = Pick<ListedTree, 'around' | 'aerial' | 'wood'> & StandingTree;

/** Points by squares of a side, to ask which are near. */
function squares(side: number) {
  const all = new Map<string, { x: number; z: number; r: number }[]>();
  return {
    add(x: number, z: number, r: number) {
      const key = `${Math.floor(x / side)},${Math.floor(z / side)}`, list = all.get(key);
      if (list) list.push({ x, z, r }); else all.set(key, [{ x, z, r }]);
    },
    /** Whether one is nearer than its own r, or than `least`. */
    near(x: number, z: number, least = 0) {
      const i = Math.floor(x / side), j = Math.floor(z / side);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (all.get(`${i + di},${j + dj}`)?.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < Math.max(p.r, least) ** 2)) return true;
      }
      return false;
    },
  };
}

/** Two points of one crown are nearer than this, m: seen from the air, one tree. */
const crown = (height: number) => 5 + 0.15 * height;
/** Nearer than this, m, two trees of a list are one, listed twice or placed by their street number only. */
const ROOM = 2.5;
/** Points no nearer to each other than d stand some 0.7/d² dense, a grid's 1/d²: so much closer to be as dense. */
const AS_GRID = 0.85;
/** How far a tree is moved off a street or a wall, m: lists and map disagree by so much. */
const STEP_ASIDE = [1, 2, 3];

/**
 * Trees of a list among those land cover gives. A tree of the list stands where it is listed or, where blocked,
 * a step aside, else not at all; made-up ones stand only where the list does not know every tree.
 * Woods seen from the air are planted no denser than ours: spacing, m.
 */
export function joinTrees<T>(
  made: readonly T[], where: (tree: T) => readonly [x: number, z: number], listed: readonly Spot[], spacing: number, blocked: (x: number, z: number) => boolean,
): { made: T[]; listed: StandingTree[] } {
  const known = squares(SCAN), stand = squares(SCAN), out: StandingTree[] = [];
  for (const t of listed) known.add(t.x, t.z, t.around);
  // Those someone visited first, then the tallest.
  for (const t of [...listed].sort((a, b) => Number(!!a.aerial) - Number(!!b.aerial) || b.height - a.height)) {
    const apart = t.aerial ? Math.max(crown(t.height), t.wood ? AS_GRID * spacing : 0) : ROOM;
    if (stand.near(t.x, t.z, apart)) continue;
    let at: [number, number] | undefined = blocked(t.x, t.z) ? undefined : [t.x, t.z];
    for (const far of STEP_ASIDE) {
      for (let k = 0; k < 8 && !at; k++) {
        const x = t.x + far * Math.sin(k * Math.PI / 4), z = t.z + far * Math.cos(k * Math.PI / 4);
        if (!blocked(x, z) && !stand.near(x, z, apart)) at = [x, z];
      }
    }
    if (!at) continue;
    stand.add(...at, 0);
    out.push({ x: at[0], z: at[1], height: t.height, kind: t.kind, seed: t.seed });
  }
  return { made: made.filter((t) => !known.near(...where(t))), listed: out };
}

/** What keeps a listed tree off: streets as wide as they are drawn, not with the room that a made-up tree leaves. */
export const listedBlocker = (c: Omit<TreeClearings, 'roads'> & { roads: readonly { line: TreeClearings['roads'][number]['line']; drawn: number }[] }) =>
  treeBlocker({ ...c, roads: c.roads.map(({ line, drawn }) => ({ line, half: drawn, paved: drawn })) });

/** The trees that lists have in these z14 tiles, in metres, and which lists. */
export async function listedTrees(tiles: readonly TileKey[], local: (lat: number, lon: number) => readonly [x: number, z: number], lists = CITY_TREES) {
  const trees: Spot[] = [], sources = new Set<string>();
  for (const tile of tiles) {
    const b = tileBounds(tile);
    for (const list of lists) {
      if (list.west >= b.east || list.east <= b.west || list.south >= b.north || list.north <= b.south) continue;
      for (const t of await list.read(tile)) {
        const kind = treeKind(t.species);
        if (kind === undefined) continue;
        const [x, z] = local(t.lat, t.lon), { around, aerial, wood } = t;
        trees.push({ x, z, kind, height: treeHeight(t), around, aerial, wood, seed: (Math.imul(Math.round(t.lat * 1e6), 73856093) ^ Math.imul(Math.round(t.lon * 1e6), 19349663)) >>> 24 });
        sources.add(list.source);
      }
    }
  }
  return { trees, sources: [...sources] };
}
