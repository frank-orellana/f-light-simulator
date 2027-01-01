import { computed, onScopeDispose, ref, watch, type Ref } from 'vue';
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
 * The default layout of each kind of aircraft: where its elements start before the player
 * moves them. The same for now: each kind shows only its own elements (OSD_ITEM_CATEGORIES).
 */
export const DEFAULT_LAYOUTS: Record<AircraftCategory, Layout> = { airplane: BASE, helicopter: BASE, drone: BASE };

/** Where an element sits for a kind of aircraft: where the player put it, else the default. */
export const placementOf = (osd: OsdSettings, category: AircraftCategory, orientation: Orientation, item: PlacedOsdItem) =>
  osdLayoutOf(osd, category).places[orientation][item] ?? DEFAULT_LAYOUTS[category][orientation][item];

/**
 * The race info's default place in landscape is above the left on-screen stick: the area
 * reaches the bottom there, so it is lifted by the height the sticks take (none without them).
 */
export const RACE_LIFT = { top: 'calc(100% - var(--sticks-space, 0px))' };
/**
 * The flight data's default place in landscape (BASE), but never lower than just above the left stick, which reaches
 * nearly half the height on a phone. Its bottom edge is placed: 0.7 of its own height (the 70%) below 30 % from the top.
 */
export const dataAboveStick = (scale: number) => ({
  left: '0', top: 'auto', bottom: '70%',
  transform: `translateY(min(${70 * scale}%, 70dvh - 7px - var(--sticks-space, 0px)))${scale === 1 ? '' : ` scale(${scale})`}`, transformOrigin: '0 100%',
});
/** On a low screen (a phone on its side, a small tablet) the flight data is there: the race info goes to the top right, narrow, beside the help button or the flaps' (px they take). */
export const useLow = () => useMedia('(orientation: landscape) and (max-height: 640px)');
export const lowRace = (taken: number, scale: number) => ({
  left: 'auto', right: `${taken}px`, top: '0', maxWidth: '190px', transform: `scale(${scale})`, transformOrigin: '100% 0',
});

/**
 * CSS for a placement: the element's own anchor sits at the same fraction of the screen.
 * scale: drawn larger or smaller round that anchor, so it stays in its corner or edge.
 */
export const placementStyle = ({ x, y }: OsdPlacement, scale = 1) => ({
  left: `${x * 100}%`, top: `${y * 100}%`,
  transform: `translate(${-x * 100}%, ${-y * 100}%)${scale === 1 ? '' : ` scale(${scale})`}`,
  transformOrigin: `${x * 100}% ${y * 100}%`,
});

/** The drone OSD's size, px, before the player's own scale. */
export const DRONE_OSD = { landscape: [360, 200], portrait: [260, 220] } as const;

/** The window's shape, not the device's: a narrow desktop window counts as portrait. */
export function useOrientation() {
  const portrait = useMedia('(orientation: portrait)');
  return computed<Orientation>(() => (portrait.value ? 'portrait' : 'landscape'));
}

/** A phone's screen, where the sticks, a lesson's card and the flight data fill the left side. */
export const useCompact = () => useMedia('((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px))');
/** Where the flaps' buttons go there: on the free right edge, above the right stick. */
export const COMPACT_FLAPS: Record<Orientation, OsdPlacement> = { landscape: { x: 1, y: 0.12 }, portrait: { x: 1, y: 0.56 } };
/** On its side in a browser that keeps its bars: as high as it goes, beside the help button, or the right stick would cover it. */
export const SHORT_FLAPS: OsdPlacement = { x: 0.93, y: 0 };
/** The flight data there: beside the left stick, which reaches up to the buttons, from the bottom up. The sticks are as wide as the height they take. */
export const shortData = (scale: number) => ({ left: 'calc(var(--sticks-space, 0px) + 12px)', top: 'auto', bottom: '0', transform: `scale(${scale})`, transformOrigin: '0 100%' });
export const useShort = () => useMedia('(orientation: landscape) and (max-height: 340px)');

export function useMedia(media: string) {
  const query = matchMedia(media), matches = ref(query.matches);
  const update = () => { matches.value = query.matches; };
  query.addEventListener('change', update);
  onScopeDispose(() => query.removeEventListener('change', update));
  return matches;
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
