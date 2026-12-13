import { CONTROLLER_FILE_END, controllerToFile, type ControllerProfile, type MadeOn } from '@f-light/core/profile';
import { browserSummary } from '../platform/telemetry';

/** Where a setup is being made: coarse browser and OS, and the controller at index as the
 *  browser reports it (left out if it is not connected). */
export function madeOnHere(index: number): MadeOn {
  const pad = navigator.getGamepads?.()[index];
  return {
    system: browserSummary(),
    ...(pad ? { pad: { id: pad.id, mapping: pad.mapping, axes: pad.axes.length, buttons: pad.buttons.length } } : {}),
  };
}

/** Saves a controller as a file named after it, through the browser's download.
 *  key: the controller model it was made with. */
export function downloadController(key: string, c: ControllerProfile, title: string) {
  const blob = new Blob([controllerToFile(key, c)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = (title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'controller') + CONTROLLER_FILE_END;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
