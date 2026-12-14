import { onScopeDispose, ref, watch, type Ref } from 'vue';
import type { Orientation, OsdPlacement, OsdSettings, PlacedOsdItem } from '@f-light/core/settings';

/**
 * Built-in positions, used for every element the player has not moved. Landscape keeps the
 * corners and the top centre; portrait stacks along the top, and its area ends above the
 * on-screen sticks (see Osd.vue). The top-left corner belongs to the in-flight buttons.
 */
export const DEFAULT_LAYOUTS: Record<Orientation, Record<PlacedOsdItem, OsdPlacement>> = {
  landscape: {
    flightData: { x: 0, y: 0.3 },
    attitude: { x: 0.5, y: 0 },
    performance: { x: 1, y: 0 },
    radioScreen: { x: 0.5, y: 1 }, // between the sticks
    race: { x: 0, y: 1 }, // above the left stick (RACE_LIFT)
  },
  portrait: {
    flightData: { x: 0, y: 0.14 },
    performance: { x: 1, y: 0.14 },
    attitude: { x: 0.5, y: 0.26 },
    radioScreen: { x: 0.5, y: 1 }, // above the sticks: there is no room between them
    race: { x: 0, y: 1 }, // above the left stick: the area already ends above them
  },
};

export const placementOf = (osd: OsdSettings, orientation: Orientation, item: PlacedOsdItem) =>
  osd.layouts[orientation][item] ?? DEFAULT_LAYOUTS[orientation][item];

/**
 * The race info's default place in landscape is above the left on-screen stick: the area
 * reaches the bottom there, so it is lifted by the height the sticks take (none without them).
 */
export const RACE_LIFT = { top: 'calc(100% - var(--sticks-space, 0px))' };

/**
 * CSS for a placement: the element's own anchor sits at the same fraction of the screen.
 * scale: drawn larger or smaller round that anchor, so it stays in its corner or edge.
 */
export const placementStyle = ({ x, y }: OsdPlacement, scale = 1) => ({
  left: `${x * 100}%`, top: `${y * 100}%`,
  transform: `translate(${-x * 100}%, ${-y * 100}%)${scale === 1 ? '' : ` scale(${scale})`}`,
  transformOrigin: `${x * 100}% ${y * 100}%`,
});

/** The window's shape, not the device's: a narrow desktop window counts as portrait. */
export function useOrientation() {
  const query = matchMedia('(orientation: portrait)');
  const orientation = ref<Orientation>(query.matches ? 'portrait' : 'landscape');
  const update = () => { orientation.value = query.matches ? 'portrait' : 'landscape'; };
  query.addEventListener('change', update);
  onScopeDispose(() => query.removeEventListener('change', update));
  return orientation;
}

const ROTATED_KEY = 'f-light.rotated';

/**
 * Whether to mention portrait and landscape to the player: on touch devices (phones and
 * tablets rotate), when the window is portrait now, or once its shape has ever changed.
 */
export function useCanRotate(orientation: Ref<Orientation>) {
  let seen = false;
  try { seen = localStorage.getItem(ROTATED_KEY) === '1'; } catch { /* storage blocked */ }
  const canRotate = ref(seen || matchMedia('(pointer: coarse)').matches || orientation.value === 'portrait');
  watch(orientation, () => {
    canRotate.value = true;
    try { localStorage.setItem(ROTATED_KEY, '1'); } catch { /* storage blocked */ }
  });
  return canRotate;
}

/** Placement for an element whose top-left corner is at (left, top) inside the area. */
export function placementAt(left: number, top: number, size: DOMRect, area: DOMRect): OsdPlacement {
  const fraction = (offset: number, free: number) => {
    const f = Math.min(1, Math.max(0, offset / Math.max(1, free)));
    // Snap to the edges and the centre line.
    const snapped = [0, 0.5, 1].find((s) => Math.abs(s - f) < 0.02) ?? f;
    return Math.round(snapped * 1000) / 1000;
  };
  return { x: fraction(left, area.width - size.width), y: fraction(top, area.height - size.height) };
}
