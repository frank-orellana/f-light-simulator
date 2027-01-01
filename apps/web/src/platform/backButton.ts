// The browser's (or the phone's) back button inside the game: it never leaves the page. The
// game keeps one extra history entry; going back from it calls back() and puts it again, so a
// back press goes to the previous screen (as Esc does) or does nothing.

import { reportAsyncError } from './errors';

const GUARD = { fLightBack: true };

/**
 * Starts the guard and returns its stop. The entry is added on the first press or key, as
 * browsers may skip history entries added before the player has touched the page.
 */
export function guardBackButton(back: () => void): () => void {
  if (import.meta.env.MODE === 'android') {
    const listener = import('@capacitor/app').then(({ App }) => App.addListener('backButton', back)).catch((error: unknown) => {
      reportAsyncError(error);
      return undefined;
    });
    return () => { listener.then(handle => handle?.remove()).catch(reportAsyncError); };
  }

  let armed = false;
  const arm = (e: Event) => {
    if (armed || !e.isTrusted) return; // not pressEscape's, for a gamepad's B
    armed = true;
    history.pushState(GUARD, '');
    removeEventListener('pointerdown', arm, true);
    removeEventListener('keydown', arm, true);
  };
  const pop = () => {
    if (!armed) return;
    history.pushState(GUARD, '');
    back();
  };
  addEventListener('pointerdown', arm, true);
  addEventListener('keydown', arm, true);
  addEventListener('popstate', pop);
  return () => {
    removeEventListener('pointerdown', arm, true);
    removeEventListener('keydown', arm, true);
    removeEventListener('popstate', pop);
  };
}

/**
 * Esc, as if pressed: every screen already goes back on it (dialogs, the setups, the menu), so
 * the back button does the same through one path.
 */
export function pressEscape() {
  for (const type of ['keydown', 'keyup'] as const) {
    dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  }
}
