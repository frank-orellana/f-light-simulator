// The picture of a map seen from above, to pick a start on (StartPicker.vue): its photos, sharper as it is zoomed in, or
// its runways and buildings in plain colours where it has none. A flat canvas: the scene behind the menu is of another
// map, and would cost a phone far more.
import { localToGeo, waterAt, type FieldMap, type GroundImage, type Structure } from '@f-light/core/map';
import { tileName, tileOf, tileRect, WorldGround, type TileKey } from '@f-light/core/worldTiles';
import { decodeWorldWater, WORLD_WATER_VERSION, WORLD_WATER_ZOOM } from '@f-light/core/worldWater';
import { reportAsyncError } from '../platform/errors';
import { placeFetch } from '../platform/placeFiles';
import type { TileSource } from '../platform/places';
import { fetchPhoto, fetchTileFile } from '../render/worldFiles';

/** What is seen: the middle, and how many metres a pixel of the page is. North is up. */
export interface MapView { x: number; z: number; scale: number }

/** The world's photos, from the coarsest drawn to the finest there is over some cities. A map's own lie over those up to WORLD. */
const COARSEST = 9, WORLD = 13, FINEST = 18;
/** Photos kept at most, and the side a map's own are read at, pixels: a phone's memory. */
const KEPT = 160, RING_PX = 2048;
/** A tile is drawn at most this much larger than it is before the next finer ones are asked for. */
const BLUR = 1.4;
const TILE_PX = 256;

const LAND = '#5f7f4a', COLOURS: Record<Structure['kind'], string> = {
  runway: '#3f4a54', taxiway: '#66727d', apron: '#7d8894', hangar: '#c9d2da', building: '#c9d2da', house: '#c98a5a',
};

/** tiles: this map's scenery, as the one flown behind the menu may be another. */
export function createStartMap(canvas: HTMLCanvasElement, map: FieldMap, tiles: TileSource) {
  // Firefox on a phone drew photos in other tiles' places when its GPU draws the canvas (AXEXK, an Adreno 650; not seen on a PC):
  // there the processor does.
  const g = canvas.getContext('2d', { willReadFrequently: navigator.userAgent.includes('Firefox') })!;
  /** null: on its way, or there is none. */
  const photos = new Map<string, ImageBitmap | null>();
  let view: MapView = { x: 0, z: 0, scale: 10 }, asked = 0, gone = false;

  const redraw = () => {
    if (!asked && !gone) asked = requestAnimationFrame(() => { asked = 0; draw(); });
  };
  /** The photo by this name if it is here, else it is asked for. */
  function photo(name: string, load: () => Promise<ImageBitmap | undefined>) {
    const have = photos.get(name);
    if (have !== undefined) {
      photos.delete(name); // the last used at the end
      photos.set(name, have);
      return have;
    }
    photos.set(name, null);
    load().then((bitmap) => {
      if (gone || !bitmap) return bitmap?.close();
      photos.set(name, bitmap);
      redraw();
    }).catch(reportAsyncError);
    return null;
  }
  const ring = (r: GroundImage) => photo(r.file, async () => {
    const res = await placeFetch(r.file);
    if (!res.ok) return undefined;
    const side = Math.min(RING_PX, r.pixels);
    return createImageBitmap(await res.blob(), { resizeWidth: side, resizeHeight: side });
  });
  const tile = (name: string) => photo(name, async () => {
    const blob = await fetchPhoto(name, map.bundledTiles, tiles).catch(() => undefined);
    return blob && createImageBitmap(blob);
  });

  function draw() {
    const ratio = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    const { x, z, scale } = view;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = LAND;
    g.fillRect(0, 0, w, h);
    const x0 = x - w / 2 * scale, x1 = x + w / 2 * scale, z0 = z - h / 2 * scale, z1 = z + h / 2 * scale;
    /** A picture over these metres; half a pixel wider, or the seams show. */
    const put = (image: ImageBitmap, r: { x0: number; z0: number; x1: number; z1: number }) =>
      g.drawImage(image, (r.x0 - x0) / scale - 0.25, (z1 - r.z1) / scale - 0.25, (r.x1 - r.x0) / scale + 0.5, (r.z1 - r.z0) / scale + 0.5);

    let level = COARSEST, side = Infinity;
    const tiles: { key: TileKey; image: ImageBitmap; r: ReturnType<typeof tileRect> }[] = [], sought = new Map<number, { a: TileKey; b: TileKey }>();
    /** Whether finer tiles hide all that is seen of this one: drawn over each other, they would be most of the work. */
    const hidden = ({ z, x, y }: TileKey) => {
      const finer = sought.get(z + 1);
      return !!finer && [0, 1, 2, 3].every((i) => {
        const tx = 2 * x + i % 2, ty = 2 * y + (i >> 1);
        return tx < finer.a.x || tx > finer.b.x || ty < finer.a.y || ty > finer.b.y || !!photos.get(tileName({ z: z + 1, x: tx, y: ty }));
      });
    };
    const putTiles = (from: number, to: number) => { for (const { key, image, r } of tiles) if (key.z >= from && key.z <= to && !hidden(key)) put(image, r); };
    /** Asks for the tiles of a zoom in sight, to go over what is drawn; false: these are fine enough. */
    const layer = (zoom: number) => {
      const origin = map.origin!, a = tileOf(...localToGeo(origin, x0, z1), zoom), b = tileOf(...localToGeo(origin, x1, z0), zoom);
      sought.set(zoom, { a, b });
      for (let ty = a.y; ty <= b.y; ty++) {
        for (let tx = a.x; tx <= b.x; tx++) {
          // Only where the coarser one is there: beyond the photos nothing is asked for in vain.
          if (zoom > COARSEST && !photos.get(tileName({ z: zoom - 1, x: tx >> 1, y: ty >> 1 }))) continue;
          const key = { z: zoom, x: tx, y: ty }, r = tileRect(origin, key), image = tile(tileName(key));
          side = r.x1 - r.x0;
          if (image) tiles.push({ key, image, r });
        }
      }
      return side / TILE_PX > scale * ratio ** -1 * BLUR;
    };
    let more = !!map.origin;
    while (more && level <= FINEST) more = layer(level++);
    putTiles(COARSEST, WORLD);
    let sharpest = Infinity;
    for (const r of map.imagery ?? []) {
      const [cx, cz] = r.centre ?? [0, 0], box = { x0: cx - r.half, z0: cz - r.half, x1: cx + r.half, z1: cz + r.half };
      if (box.x0 > x1 || box.x1 < x0 || box.z0 > z1 || box.z1 < z0) continue;
      if (sharpest > scale / ratio * BLUR) { // the wider one is not sharp enough
        const image = ring(r);
        if (image) put(image, box);
      }
      sharpest = 2 * r.half / Math.min(RING_PX, r.pixels);
    }
    putTiles(WORLD + 1, FINEST);
    if (!map.imagery?.length) for (const s of map.structures) structure(s, x0, z1, scale);
    for (const name of photos.keys()) {
      if (photos.size <= KEPT) break;
      photos.get(name)?.close();
      photos.delete(name);
    }
  }
  function structure(s: Structure, x0: number, z1: number, scale: number) {
    if (s.removed) return;
    g.save();
    g.translate((s.x - x0) / scale, (z1 - s.z) / scale);
    g.rotate(s.heading ?? 0);
    g.fillStyle = COLOURS[s.kind];
    const w = Math.max(1.5, s.width / scale), l = Math.max(1.5, s.length / scale);
    g.fillRect(-w / 2, -l / 2, w, l);
    g.restore();
  }

  const water = map.origin && new WorldGround(map.origin), waters = new Map<string, Promise<void>>();
  return {
    show(next: MapView) { view = next; redraw(); },
    redraw,
    /** Whether x, z is water: the map's own grid, beyond it the world's tiles; not known: false (the flight looks again). */
    async isWater(x: number, z: number): Promise<boolean> {
      if (map.water && Math.max(Math.abs(x), Math.abs(z)) < map.water.reach) return waterAt(map.water, x, z);
      if (!water) return false;
      const key = tileOf(...localToGeo(map.origin!, x, z), WORLD_WATER_ZOOM), name = tileName(key);
      if (!waters.has(name)) {
        waters.set(name, fetchTileFile('water', name, WORLD_WATER_VERSION, tiles).then((file) => { if (file) water.setWater(key, decodeWorldWater(file)); }));
      }
      await waters.get(name)!.catch(() => { waters.delete(name); });
      return (water.waterDepthAt(x, z) ?? 0) > 0;
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(asked);
      for (const p of photos.values()) p?.close();
      photos.clear();
    },
  };
}
