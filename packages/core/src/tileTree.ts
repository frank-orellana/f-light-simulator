// The tiles to draw around a camera, as a quadtree (worldTiles.ts) that stays: the renderer asks twice a second, all
// flight long, and made some 300 tiles, their parents and their names anew each time. Here each is made once, with
// what is asked of it again and again.
import { localToGeo, type GeoPoint } from './map.ts';
import { detailCap, tileName, tileOf, tileRect, type DetailAreas, type DetailZone, type TileChoice, type TileKey, type TileRect } from './worldTiles.ts';

/** So many tiles are kept; past that it starts over. A look around takes a few hundred. */
const MOST = 8000;

export interface TileNode extends TileKey {
  readonly name: string;
  /** Where it is in the map's frame. */
  readonly rect: TileRect;
  /** The tiles it is in, from the coarsest down to itself. */
  readonly chain: readonly TileNode[];
}
class Node implements TileNode {
  readonly z: number;
  readonly x: number;
  readonly y: number;
  readonly name: string;
  readonly rect: TileRect;
  readonly chain: readonly TileNode[];
  /** Whether it may split at all. */
  readonly splits: boolean;
  children: Node[] | undefined;
  constructor(tile: TileKey, rect: TileRect, over: readonly TileNode[], splits: boolean) {
    this.z = tile.z;
    this.x = tile.x;
    this.y = tile.y;
    this.name = tileName(tile);
    this.rect = rect;
    this.chain = [...over, this];
    this.splits = splits;
  }
}

/** Of a place, with the detail it has: for another, or for more detail, another tree. */
export class TileTree {
  private readonly roots = new Map<number, Node>();
  private readonly found: Node[] = [];
  private count = 0;
  private x = 0;
  private z = 0;
  private height = 0;
  private readonly origin: GeoPoint;
  private readonly choice: TileChoice;
  private readonly areas: DetailAreas;

  constructor(origin: GeoPoint, choice: TileChoice, areas: DetailAreas = {}) {
    this.origin = origin;
    this.choice = choice;
    this.areas = areas;
  }

  /**
   * The tiles to draw around a camera at x, z in the map's local frame, height metres above
   * the ground: they cover reach around it without gaps or overlaps, each as fine as its
   * distance asks (TileChoice.split), at most maxZoom (or a higher zoom inside any overlapping
   * DetailZone, DetailPolygon or painted DetailTile, capped at MAX_DETAIL_ZOOM). The list is used again by the next call.
   */
  around(x: number, z: number, height: number): readonly TileNode[] {
    const { origin, choice: { minZoom, reach }, roots } = this;
    if (this.count > MOST) {
      roots.clear();
      this.count = 0;
    }
    this.x = x;
    this.z = z;
    this.height = height;
    this.found.length = 0;
    // The coarsest tiles around the camera: as many as reach needs.
    const [lat, lon] = localToGeo(origin, x, z), centre = tileOf(lat, lon, minZoom), n = 2 ** minZoom, side = tileRect(origin, centre);
    const across = Math.ceil(reach / Math.min(side.x1 - side.x0, side.z1 - side.z0)) + 1;
    for (let j = -across; j <= across; j++) {
      const y = centre.y + j;
      if (y < 0 || y >= n) continue;
      for (let i = -across; i <= across; i++) {
        const column = (((centre.x + i) % n) + n) % n, key = column * n + y;
        let root = roots.get(key);
        if (!root) roots.set(key, root = this.node({ z: minZoom, x: column, y }, []));
        this.visit(root);
      }
    }
    return this.found;
  }

  private node(tile: TileKey, over: readonly TileNode[]) {
    const rect = tileRect(this.origin, tile);
    this.count++;
    return new Node(tile, rect, over, tile.z < detailCap(this.areas, tile, rect, this.choice.maxZoom));
  }

  private visit(tile: Node) {
    const { rect: r } = tile, dx = Math.max(r.x0 - this.x, 0, this.x - r.x1), dz = Math.max(r.z0 - this.z, 0, this.z - r.z1), level = dx * dx + dz * dz;
    if (Math.sqrt(level) > this.choice.reach) return; // out of reach; not Math.hypot: it makes garbage
    if (!tile.splits || Math.sqrt(level + this.height * this.height) >= this.choice.split * (r.x1 - r.x0)) {
      this.found.push(tile);
      return;
    }
    tile.children ??= [0, 1, 2, 3].map((k) => this.node({ z: tile.z + 1, x: tile.x * 2 + (k & 1), y: tile.y * 2 + (k >> 1) }, tile.chain));
    for (let k = 0; k < 4; k++) this.visit(tile.children[k]);
  }
}

/** The same, once, for whoever asks no more than that. */
export function tilesAround(origin: GeoPoint, x: number, z: number, height: number, choice: TileChoice, detail: readonly DetailZone[] | DetailAreas = {}): TileKey[] {
  const areas = Array.isArray(detail) ? { zones: detail as readonly DetailZone[] } : detail as DetailAreas;
  return new TileTree(origin, choice, areas).around(x, z, height).map((tile) => ({ z: tile.z, x: tile.x, y: tile.y }));
}
