import { CONTROLLER_FILE_END, controllerToFile, type ControllerProfile, type MadeOn } from '@f-light/core/profile';
import { saveFile } from '../platform/androidApp';
import { reportAsyncError } from '../platform/errors';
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

/** Saves a controller as a file named after it, with the downloads.
 *  key: the controller model it was made with. */
export function downloadController(key: string, c: ControllerProfile, title: string) {
  const name = (title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'controller') + CONTROLLER_FILE_END;
  saveFile(name, controllerToFile(key, c)).catch(reportAsyncError);
}
