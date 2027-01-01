// The start menu's one turntable (render/preview.ts), moved between its screens: a WebGL engine,
// its shaders and the models it has loaded stay while the menu is open, so opening the list of
// maps and coming back does not load the aircraft again. It is made under the welcome screen,
// so the aircraft is in by the time the menu shows.
import { ref, watch } from 'vue';
import { reportAsyncError } from '../platform/errors';
import type { AircraftSpec } from '@f-light/core/aircraft';
import { createPreview, type Preview } from '../render/preview';

export interface Turntable {
  canvas: HTMLCanvasElement;
  preview: Preview;
  /** The aircraft on it, and whether it is still on its way. */
  aircraft?: AircraftSpec;
  loading: boolean;
  /** Told when an aircraft is on its way (true), or in and drawn (false). */
  onLoading?: (on: boolean) => void;
}

let current: Turntable | undefined;
/** A full screen is over the menu, or a flight starts from it: nobody waits for the turntable, and drawing it slows the rest. */
export const covered = ref(false);
watch(covered, (on) => current?.preview.setCovered(on), { flush: 'sync' });

/** The menu's turntable, made when there is none. Throws when there is no 3D here. */
export function turntable(): Turntable {
  if (current) return current;
  const canvas = document.createElement('canvas');
  const table: Turntable = {
    canvas,
    loading: false,
    preview: createPreview(canvas, (on) => {
      table.loading = on;
      table.onLoading?.(on);
    }),
  };
  table.preview.setCovered(covered.value);
  return (current = table);
}

/** Puts this aircraft on it, unless it is the one there. */
export function putOn(table: Turntable, aircraft: AircraftSpec) {
  if (table.aircraft === aircraft) return;
  table.aircraft = aircraft;
  table.preview.show(aircraft);
}

/** The menu closes: the flight needs the memory. */
export function disposeTurntable() {
  current?.preview.dispose().catch(reportAsyncError);
  current = undefined;
}
