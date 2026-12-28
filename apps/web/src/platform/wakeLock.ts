// The screen kept on while a phone or tablet is flown with a controller: nothing touches the
// screen then, and it would dim and lock mid-flight. The Screen Wake Lock API (HTTPS or
// localhost only; current browsers and Android's WebView); the browser drops the lock while
// the page is hidden, so it is asked for again on return. Without it the screen sleeps as
// before. The desktop app keeps the display awake by itself (main.cjs).

interface Lock { released: boolean; release(): Promise<void> }
const { wakeLock } = navigator as { wakeLock?: { request(type: 'screen'): Promise<Lock> } };

let wanted = false;
let lock: Lock | undefined;
let asking = false;

function ask() {
  if (!wakeLock || !wanted || asking || document.hidden || (lock && !lock.released)) return;
  asking = true;
  wakeLock.request('screen').then((got) => {
    asking = false;
    lock = got;
    if (!wanted) release(); // no longer wanted while it was being given
  }, () => {
    asking = false; // refused (battery saver, a policy): the screen sleeps as it would
  });
}

function release() {
  const held = lock;
  lock = undefined;
  held?.release().catch(() => { /* already released by the browser */ });
}

document.addEventListener('visibilitychange', ask);

/** Keep the screen on (true) or let it sleep again (false); called as often as the state changes. */
export function keepScreenOn(on: boolean) {
  wanted = on;
  if (on) ask();
  else release();
}
