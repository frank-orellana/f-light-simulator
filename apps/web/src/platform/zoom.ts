// Zoom gestures on the 3D view: a two-finger pinch on touch screens, Ctrl + mouse wheel on a
// computer (browsers also report a trackpad pinch that way). Ctrl + wheel over the 3D view
// no longer zooms the page.

/** Degrees of field of view per doubling of the distance between the fingers. */
const PINCH = 20;
/** Degrees per pixel of wheel movement: one mouse-wheel notch (about 100 px) is 5°. */
const WHEEL = 0.05;
const LINE = 33; // pixels per line, for browsers that report the wheel in lines (Firefox)

/**
 * onZoom gets the degrees to add to the field of view (positive widens: fingers together or
 * wheel down); onEnd runs when a gesture finishes. active() decides whether to listen now.
 */
export function createZoomGestures(active: () => boolean, onZoom: (degrees: number) => void, onEnd: () => void) {
  const fingers = new Map<number, { x: number; y: number }>();
  let spread = 0; // distance between the two fingers, 0 when not pinching
  const onView = (e: Event) => e.target instanceof HTMLCanvasElement;
  const distance = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || !onView(e) || !active()) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    spread = fingers.size === 2 ? distance() : 0;
  };
  const move = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!spread) return;
    const now = distance();
    if (now > 0) onZoom(-PINCH * Math.log2(now / spread));
    spread = now;
  };
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    if (spread) onEnd();
    spread = 0;
  };
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey || !onView(e) || !active()) return;
    e.preventDefault(); // otherwise the browser zooms the page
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
