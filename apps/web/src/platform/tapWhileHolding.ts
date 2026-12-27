// Browsers send no "click" for a tap while another finger is down: with a thumb on a stick, no
// button answered the other thumb. Here such a tap clicks its button, for every button at once.

/** Buttons take a tap by one finger while another is down; returns how to stop. */
export function tapWhileHolding(): () => void {
  /** The fingers down, each with the button it came down on, and whether another was down meanwhile. */
  const fingers = new Map<number, { button: HTMLElement | null; shared: boolean }>();
  /** A tap clicked here: the browser's own click for it, should one come, is not a second. */
  let clicked = -1;
  const buttonAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('button, a[href]') : null);

  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    clicked = -1;
    if (e.isPrimary) fingers.clear(); // the first finger down: any left here was lifted unseen
    fingers.set(e.pointerId, { button: buttonAt(e.target), shared: false });
    if (fingers.size > 1) for (const finger of fingers.values()) finger.shared = true;
  };
  const up = (e: PointerEvent) => {
    const finger = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    // Where it is lifted, not e.target: a touch stays with what it came down on. Slid off: no tap.
    if (!finger?.shared || !finger.button || buttonAt(document.elementFromPoint(e.clientX, e.clientY)) !== finger.button) return;
    clicked = e.pointerId;
    finger.button.click();
  };
  const cancel = (e: PointerEvent) => fingers.delete(e.pointerId);
  const click = (e: MouseEvent) => {
    if (!e.isTrusted || clicked < 0 || (e as PointerEvent).pointerId !== clicked) return;
    clicked = -1;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  addEventListener('pointerdown', down, true);
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', cancel, true);
  addEventListener('click', click, true);
  return () => {
    removeEventListener('pointerdown', down, true);
    removeEventListener('pointerup', up, true);
    removeEventListener('pointercancel', cancel, true);
    removeEventListener('click', click, true);
  };
}
