import { onScopeDispose, ref } from 'vue';
import type { Orientation, OsdItem, OsdPlacement, OsdSettings } from '@f-light/core/settings';

/**
 * Built-in positions, used for every element the player has not moved. Landscape keeps the
 * corners and the top centre; portrait stacks along the top, leaving the bottom to the touch
 * sticks. The top-left corner belongs to the in-flight buttons.
 */
export const DEFAULT_LAYOUTS: Record<Orientation, Record<OsdItem, OsdPlacement>> = {
  landscape: {
    flightData: { x: 0, y: 0.3 },
    attitude: { x: 0.5, y: 0 },
    performance: { x: 1, y: 0 },
    sticks: { x: 0.5, y: 1 },
  },
  portrait: {
    flightData: { x: 0, y: 0.14 },
    performance: { x: 1, y: 0.14 },
    attitude: { x: 0.5, y: 0.26 },
    sticks: { x: 0.5, y: 0.62 },
  },
};

export const placementOf = (osd: OsdSettings, orientation: Orientation, item: OsdItem) =>
  osd.layouts[orientation][item] ?? DEFAULT_LAYOUTS[orientation][item];

/** CSS for a placement: the element's own anchor sits at the same fraction of the screen. */
export const placementStyle = ({ x, y }: OsdPlacement) => ({
  left: `${x * 100}%`, top: `${y * 100}%`, transform: `translate(${-x * 100}%, ${-y * 100}%)`,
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
