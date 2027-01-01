// Spatial keyboard/controller focus navigation inside a menu or a window.
// Moves focus to the nearest visible, enabled interactive element in direction (dx, dy).

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';
type Roots = HTMLElement | HTMLElement[];

export function isShown(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]');
}
/** The controls inside that can take the focus, in the page's order. */
export const focusables = (roots: Roots): HTMLElement[] =>
  [roots].flat().flatMap((root) => Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isShown));

/** The focused control, if it is one inside. */
export function focusedIn(roots: Roots): HTMLElement | undefined {
  return focusables(roots).find((el) => el === document.activeElement);
}

/** Focuses the primary or selected control inside root if nothing inside it has focus yet. */
export function ensureFocus(root: HTMLElement): HTMLElement | null {
  const active = focusedIn(root);
  if (active) return active;
  const preferred = root.querySelector<HTMLElement>('[aria-pressed="true"]:not(:disabled), .fly:not(:disabled)')
    ?? focusables(root)[0]
    ?? null;
  preferred?.focus();
  return preferred;
}

export interface Box { left: number; top: number; right: number; bottom: number }
/** A control to go to; along: in the same box that scrolls that way as the one left. */
export interface Target extends Box { along?: boolean }

/**
 * The nearest of the targets from a control along (dx, dy), its index; -1: none lies that way. In a box that
 * scrolls that way its next one comes first, in view or not, before anything nearer outside; sideways only one
 * in the same row.
 */
export function nearest(from: Box, targets: readonly Target[], dx: number, dy: number): number {
  const center = (b: Box) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
  const at = center(from);
  let best = -1, bestScore = Infinity, bestInside = false;
  targets.forEach((target, i) => {
    const to = center(target);
    const vx = to.x - at.x, vy = to.y - at.y;
    const along = vx * dx + vy * dy;
    if (along <= 2) return;
    const inside = !!target.along && (!dx || (target.top < from.bottom && target.bottom > from.top));
    if (bestInside && !inside) return;
    // Prefer controls aligned on the travel axis while still allowing diagonal jumps between panes.
    const score = along + Math.abs(vx * dy - vy * dx) * 2.4;
    if (score < bestScore || inside !== bestInside) [best, bestScore, bestInside] = [i, score, inside];
  });
  return best;
}

/** The boxes around a control that scroll, sideways or up and down; the nearest first. */
function scrollers(el: HTMLElement): { el: HTMLElement; x: boolean; y: boolean }[] {
  const out = [];
  for (let up = el.parentElement; up; up = up.parentElement) {
    const wide = up.scrollWidth > up.clientWidth + 1, tall = up.scrollHeight > up.clientHeight + 1;
    if (!wide && !tall) continue;
    const s = getComputedStyle(up), x = wide && /auto|scroll/.test(s.overflowX), y = tall && /auto|scroll/.test(s.overflowY);
    if (x || y) out.push({ el: up, x, y });
  }
  return out;
}
/** Scrolled out of view in a box that from is not in: nobody goes there from outside. */
function scrolledAway(el: HTMLElement, from: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return scrollers(el).some((s) => {
    const b = s.el.getBoundingClientRect();
    return !s.el.contains(from) && (r.bottom <= b.top || r.top >= b.bottom || r.right <= b.left || r.left >= b.right);
  });
}

function boxOf(el: HTMLElement): Box {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return { left, top, right, bottom };
}

function show(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * Moves focus from the currently focused element in root along (dx, dy), where dx is right (+1)
 * or left (-1) and dy is down (+1) or up (-1). Returns true when focus landed on an element.
 * over: a box that lies over root, with controls of its own. It comes first, is gone through as one, and
 * a control under it is reached from it.
 */
export function moveFocus(root: HTMLElement, dx: number, dy: number, over?: HTMLElement): boolean {
  const roots = over ? [root, over] : root, active = focusedIn(roots);
  if (!active) {
    const first = over ? focusables(over)[0] : ensureFocus(root);
    if (first) show(first);
    return !!first;
  }
  const box = over?.contains(active) ? over : scrollers(active).find((s) => (dx ? s.x : s.y))?.el;
  const next = (among: HTMLElement[]) => among[nearest(boxOf(active), among.map((el) => ({ ...boxOf(el), along: !!box?.contains(el) })), dx, dy)];
  let to: HTMLElement | undefined = next(focusables(roots).filter((el) => el !== active && !scrolledAway(el, active)));
  if (to && over && !over.contains(active) && !over.contains(to)) {
    const { left, top, right, bottom } = boxOf(to);
    if (over.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))) to = next(focusables(over)) ?? focusables(over)[0] ?? to;
  }
  if (to) show(to);
  return !!to;
}

/** A controller's A on a control. Text, numbers, sliders and lists have nothing to press. */
export function press(el: HTMLElement) {
  if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return;
  if (el instanceof HTMLInputElement && !/^(checkbox|radio|button|submit|reset|color|file)$/.test(el.type)) return;
  el.click();
}

/** Left and right on a slider or a list change it, as the keyboard's arrows do; false: it is neither. */
function changeValue(el: HTMLElement | undefined, dx: number): boolean {
  if (el instanceof HTMLInputElement && el.type === 'range') {
    const before = el.value;
    if (dx > 0) el.stepUp(); else el.stepDown();
    if (el.value === before) return true;
  } else if (el instanceof HTMLSelectElement) {
    let i = el.selectedIndex + dx;
    while (el.options[i]?.disabled) i += dx;
    if (!el.options[i]) return true;
    el.selectedIndex = i;
  } else return false;
  for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }));
  return true;
}

let lastAt: { root: HTMLElement; at: Box } | undefined;
/** The control a controller is on in a window; where it was, if that one went (a button that starts something and gives way to others). */
function atInWindow(root: HTMLElement): HTMLElement | undefined {
  const active = focusedIn(root);
  if (active) lastAt = { root, at: boxOf(active) };
  return active;
}
function startInWindow(root: HTMLElement) {
  const all = focusables(root), at = lastAt?.root === root ? lastAt.at : undefined;
  const away = (el: HTMLElement) => { const b = boxOf(el); return at ? Math.hypot(b.left + b.right - at.left - at.right, b.top + b.bottom - at.top - at.bottom) : 0; };
  const first = all.reduce<HTMLElement | undefined>((best, el) => (!best || away(el) < away(best) ? el : best), undefined);
  if (first) show(first);
}

/** A controller's direction in a window. */
export function moveInWindow(root: HTMLElement, dx: number, dy: number) {
  const active = atInWindow(root);
  if (!active) startInWindow(root);
  else if (!dx || !changeValue(active, dx)) moveFocus(root, dx, dy);
}

/** A controller's A in a window: with nothing focused yet it only shows where it is. */
export function pressInWindow(root: HTMLElement) {
  const active = atInWindow(root);
  if (active) press(active);
  else startInWindow(root);
}
