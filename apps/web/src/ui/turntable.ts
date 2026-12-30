// The start menu's one turntable (render/preview.ts), moved between its screens: a WebGL engine,
// its shaders and the models it has loaded stay while the menu is open, so opening the list of
// maps and coming back does not load the aircraft again. It is made under the welcome screen,
// so the aircraft is in by the time the menu shows.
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

let current: Turntable | undefined, covered = false, rests: () => boolean = () => false;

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
    }, () => rests()),
  };
  table.preview.setCovered(covered);
  return (current = table);
}

/** A full screen opened over the menu, or closed: nobody sees the turntable, and drawing it slows that screen. */
export function coverTurntable(on: boolean) {
  covered = on;
  current?.preview.setCovered(on);
}

/** Has it stand still whenever this says that something goes on that would hold its frames: the flight behind the menu, being made ready. */
export function restTurntable(when: () => boolean) { rests = when; }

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
