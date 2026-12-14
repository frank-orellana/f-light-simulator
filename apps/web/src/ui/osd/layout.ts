import { onScopeDispose, ref, watch, type Ref } from 'vue';
import type { AircraftCategory } from '@f-light/core/aircraft';
import { osdLayoutOf, type Orientation, type OsdPlacement, type OsdSettings, type PlacedOsdItem } from '@f-light/core/settings';

type Layout = Record<Orientation, Record<PlacedOsdItem, OsdPlacement>>;

/**
 * Built-in positions, used for every element the player has not moved. Landscape keeps the
 * corners and the top centre; portrait stacks along the top, and its area ends above the
 * on-screen sticks (see Osd.vue). The top-left corner belongs to the in-flight buttons.
 */
const BASE: Layout = {
  landscape: {
    flightData: { x: 0, y: 0.3 },
    attitude: { x: 0.5, y: 0 },
    performance: { x: 1, y: 0 },
    radioScreen: { x: 0.5, y: 1 }, // between the sticks
    race: { x: 0, y: 1 }, // above the left stick (RACE_LIFT)
    controls: { x: 1, y: 0.3 }, // across from the flight data
    droneOsd: { x: 0.5, y: 0.5 }, // over the middle of the view, as in goggles
  },
  portrait: {
    flightData: { x: 0, y: 0.14 },
    performance: { x: 1, y: 0.14 },
    attitude: { x: 0.5, y: 0.26 },
    radioScreen: { x: 0.5, y: 1 }, // above the sticks: there is no room between them
    race: { x: 0, y: 1 }, // above the left stick: the area already ends above them
    controls: { x: 1, y: 0.3 },
    droneOsd: { x: 0.5, y: 0.45 },
  },
};

/**
 * The default layout of each kind of aircraft: where an aircraft's elements start before the
 * player moves them. The same for now: each kind shows only its own elements (OSD_ITEM_CATEGORIES).
 */
export const DEFAULT_LAYOUTS: Record<AircraftCategory, Layout> = { airplane: BASE, helicopter: BASE, drone: BASE };

/** Where an element sits for an aircraft: where the player put it, else its category's default. */
export const placementOf = (
  osd: OsdSettings, aircraft: string, category: AircraftCategory, orientation: Orientation, item: PlacedOsdItem,
) => osdLayoutOf(osd, aircraft).places[orientation][item] ?? DEFAULT_LAYOUTS[category][orientation][item];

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
