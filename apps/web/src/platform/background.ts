// The game sent to the background: another tab or app, the screen turned off. The page stops
// there, so the flight is paused under the menu rather than carried on from where it was on
// return. The Android app's activity can pause without the page being hidden: Capacitor's
// pause event counts too. The desktop app's window counts as the page (desktop.ts, followWindow).
import { reportAsyncError } from './errors';

/** Calls away() each time the game goes to the background; returns its stop. */
export function onBackground(away: () => void): () => void {
  const hidden = () => { if (document.hidden) away(); };
  document.addEventListener('visibilitychange', hidden);
  let stopped = false;
  const paused = import.meta.env.MODE === 'android'
    ? import('@capacitor/app').then(({ App }) => App.addListener('pause', away)).then((handle) => {
      if (stopped) handle.remove().catch(reportAsyncError);
      return handle;
    }).catch((error: unknown) => {
      reportAsyncError(error);
      return undefined;
    })
    : undefined;
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', hidden);
    paused?.then((handle) => handle?.remove()).catch(reportAsyncError);
  };
}
