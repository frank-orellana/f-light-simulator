// Where the flat Ground view's radio lies on the page, and how fingers and the mouse move and size it.
import { OSD_SCALE, type OsdPlacement } from '@f-light/core/settings';
import { RADIO_SHAPE, type RadioAt } from '../../render/radioView';
import type { Box } from './arrowPlace';

export interface Point { x: number; y: number }

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const upright = (width: number, height: number) => height >= width;

/** The least width in a low window (a phone on its side in a browser that keeps its bars), px: in less the texts of its OSD lie over one another. */
const READABLE = 105;
/** The screen's width at 100 %, px, in a window of this size. */
export const usualWidth = (width: number, height: number) =>
  (upright(width, height) ? Math.min(150, width * 0.28, height * 0.14) : Math.min(170, width * 0.22, Math.max(READABLE, height * 0.27)));

/** How much of the radio shows under its screen by default, in screen widths: less where the sticks need the room. */
const under = (width: number, height: number) => (upright(width, height) ? 0.12 : height <= 500 ? 0.3 : 0.6);

/** The default place: centred along the bottom of the area. grown: how much larger than usual; it grows upwards. */
export function defaultRadio(area: Box, width: number, height: number, grown = 1): RadioAt {
  const usual = usualWidth(width, height), w = usual * grown;
  return { x: (area.left + area.right) / 2, y: area.bottom - usual * under(width, height) - w * RADIO_SHAPE / 2, width: w };
}

/** The player's own place: the middle of the screen as a fraction of the area, and the size. */
export const savedRadio = (at: RadioAt, area: Box, usual: number): OsdPlacement => ({
  x: round((at.x - area.left) / (area.right - area.left)), y: round((at.y - area.top) / (area.bottom - area.top)), scale: round(at.width / usual),
});
const round = (v: number) => Math.round(v * 1e4) / 1e4;

export const placedRadio = ({ x, y, scale = 1 }: OsdPlacement, area: Box, usual: number, sticks: readonly Box[]): RadioAt => keepIn({
  x: area.left + x * (area.right - area.left), y: area.top + y * (area.bottom - area.top), width: usual * scale,
}, area, sticks);

/** Never lost: the middle of the screen stays in the area, and out from under the touch sticks, which lie over the radio. */
export function keepIn(at: RadioAt, area: Box, sticks: readonly Box[]): RadioAt {
  let x = clamp(at.x, area.left, area.right), y = clamp(at.y, area.top, area.bottom);
  for (const s of sticks) {
    if (x <= s.left || x >= s.right || y <= s.top || y >= s.bottom) continue;
    // Out by the nearest side with room there; above it always has.
    const left = s.left > area.left ? x - s.left : Infinity, right = s.right < area.right ? s.right - x : Infinity, up = y - s.top;
    if (up <= left && up <= right) y = s.top;
    else x = left < right ? s.left : s.right;
  }
  return { x, y, width: at.width };
}

/** Where the radio goes as its fingers move: one carries it; two also size it, the point between them staying on the same spot of it. */
export function carried(start: RadioAt, from: readonly Point[], to: readonly Point[], usual: number): RadioAt {
  if (from.length < 2) return { x: start.x + to[0].x - from[0].x, y: start.y + to[0].y - from[0].y, width: start.width };
  const apart = ([a, b]: readonly Point[]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const middle = ([a, b]: readonly Point[]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  return sized(start, apart(to) / apart(from), middle(from), middle(to), usual);
}

/** Larger or smaller round a point of it, which goes to another place. */
export function sized(start: RadioAt, by: number, from: Point, to: Point, usual: number): RadioAt {
  const width = clamp(start.width * by, usual * OSD_SCALE.min, usual * OSD_SCALE.max), k = width / start.width;
  return { x: to.x + (start.x - from.x) * k, y: to.y + (start.y - from.y) * k, width };
}
