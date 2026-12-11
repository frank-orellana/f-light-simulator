import { CONTROLLER_FILE_END, controllerToFile, type ControllerProfile } from '@f-light/core/profile';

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
