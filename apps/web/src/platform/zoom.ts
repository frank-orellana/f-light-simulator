// Gestures on the 3D view. Zoom: a two-finger pinch on touch screens, Ctrl + mouse wheel on a
// computer (browsers also report a trackpad pinch that way). Ctrl + wheel over the 3D view
// no longer zooms the page. Looking around: one finger, or the mouse with its left button
// held, dragged over the view, away from the sticks.

/** Degrees of field of view per doubling of the distance between the fingers. */
const PINCH = 20;
/** Degrees per pixel of wheel movement: one mouse-wheel notch (about 100 px) is 5°. */
const WHEEL = 0.05;
/** How far a finger or the mouse goes before it is a drag, px: a tap, or a thumb set down beside a stick, turns nothing. */
const DRAG = 10;
const LINE = 33; // pixels per line, for browsers that report the wheel in lines (Firefox)

/**
 * onZoom gets the degrees to add to the field of view (positive widens: fingers together or
 * wheel down); onEnd runs when a gesture finishes. active() decides whether to listen now.
 * onDrag gets the movement of a lone finger or of the mouse, px (right and down positive), and onDrop runs as it lets go.
 */
export function createViewGestures(
  active: () => boolean, onZoom: (degrees: number) => void, onEnd: () => void,
  onGrab: (x: number, y: number) => void, onDrag: (x: number, y: number) => void, onDrop: () => void,
) {
  const fingers = new Map<number, { x: number; y: number }>();
  let spread = 0; // distance between the two fingers, 0 when not pinching
  /** The lone finger, or the mouse, that may look around: where it was last, and whether it has gone far enough. */
  let drag: { id: number; x: number; y: number; on: boolean } | undefined;
  const drop = () => {
    if (drag?.on) onDrop();
    drag = undefined;
  };
  const onView = (e: Event) => e.target instanceof HTMLCanvasElement;
  /** Over something of ours that scrolls, as a list. */
  const scrolls = (e: Event) => e.composedPath().some((at) => at instanceof HTMLElement && at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY));
  const distance = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const down = (e: PointerEvent) => {
    if (!onView(e) || !active()) return;
    if (e.pointerType === 'mouse') { // no finger: it never pinches
      if (e.button === 0 && !fingers.size) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
      return;
    }
    if (e.pointerType !== 'touch') return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    spread = fingers.size === 2 ? distance() : 0;
    drop(); // two fingers zoom; one left over from that does not look around
    if (fingers.size === 1) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
  };
  const move = (e: PointerEvent) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drag?.id === e.pointerId) {
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) return drop(); // let go where the page did not hear it
      const x = e.clientX - drag.x, y = e.clientY - drag.y;
      if (!drag.on && Math.hypot(x, y) < DRAG) return;
      if (drag.on) onDrag(x, y);
      else onGrab(drag.x, drag.y); // where it began; not the first pixels, or the view would jump
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, on: true };
      return;
    }
    if (!spread || !fingers.has(e.pointerId)) return;
    const now = distance();
    if (now > 0) onZoom(-PINCH * Math.log2(now / spread));
    spread = now;
  };
  const up = (e: PointerEvent) => {
    if (drag?.id === e.pointerId) drop();
    if (!fingers.delete(e.pointerId)) return;
    if (spread) onEnd();
    spread = 0;
  };
  const wheel = (e: WheelEvent) => {
    if (!active()) return;
    const view = onView(e);
    // Otherwise the browser zooms the page; and Firefox scrolls another site's page round the game, also from the dials over the view.
    if (view || (window.parent !== window && !scrolls(e))) e.preventDefault();
    if (!view || !e.ctrlKey) return;
    onZoom(e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE : 1) * WHEEL);
    onEnd();
  };

  addEventListener('pointerdown', down);
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  addEventListener('wheel', wheel, { passive: false });
  return {
    dispose() {
      removeEventListener('pointerdown', down);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      removeEventListener('wheel', wheel);
    },
  };
}
