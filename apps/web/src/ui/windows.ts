// The windows open over the game (settings, setups, questions, results, the bug report), topmost last:
// the one place that knows which one the keyboard and the controller work. A window's root element takes
// v-window, which makes it a modal dialog's: it gets the focus as it opens, keeps Tab inside and gives the
// focus back as it closes. The controller's part is in app/usePadMenuNav.ts. The list is a module's, not
// App's: the bug report is a Vue app of its own.
import { getCurrentScope, onScopeDispose, type Directive } from 'vue';
import { focusables, isShown } from './controllerFocus.ts';

export interface WindowOptions {
  /** It shows what the controller does, so the sticks and buttons are first of all tried there: only
   *  the d-pad moves through it, and A and B work it only after the d-pad did. */
  checks?: boolean;
  /** The controller moved through it. */
  moved?: () => void;
}
export interface OpenWindow { el: HTMLElement; options: WindowOptions; opener: HTMLElement | null }

const open: OpenWindow[] = [];
/** The window in front, if any is open. */
export const topWindow = (): OpenWindow | undefined => open[open.length - 1];

/** Where a window mounted now goes: on top, but under those inside it (Vue mounts children first). */
export function placeFor(windows: readonly { el: { contains(other: never): boolean } }[], el: { contains(other: unknown): boolean }): number {
  const inside = windows.findIndex((w) => el.contains(w.el));
  return inside < 0 ? windows.length : inside;
}

export const vWindow: Directive<HTMLElement, WindowOptions | undefined> = {
  created: (el, { value }) => { prepare(el, value); },
  mounted: bring,
  updated(el, { value }) { opening.get(el)!.options = value ?? {}; },
  unmounted: endWindow,
};
/** What is on the screen all along becomes a window, until endWindow: the layout editor, over the elements it moves. */
export function startWindow(el: HTMLElement) {
  prepare(el);
  bring(el);
}
const opening = new WeakMap<HTMLElement, OpenWindow>();
function prepare(el: HTMLElement, options: WindowOptions = {}) {
  el.setAttribute('aria-modal', 'true');
  el.tabIndex = -1; // takes the focus itself: focusing a control would already say something to some
  opening.set(el, { el, options, opener: document.activeElement as HTMLElement | null });
}
function bring(el: HTMLElement) {
  const w = opening.get(el)!;
  if (!open.length) addEventListener('keydown', keepTab);
  open.splice(placeFor(open, el), 0, w);
  queueMicrotask(() => { // once Vue has put everything in the page
    if (topWindow() === w && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  });
}
export function endWindow(el: HTMLElement) {
  const w = opening.get(el)!;
  open.splice(open.indexOf(w), 1);
  el.removeAttribute('aria-modal');
  if (!open.length) removeEventListener('keydown', keepTab);
  queueMicrotask(() => giveBack(w));
}

/** The focus as the window closed: where it was before, if that is still there, in the window or menu now in
 *  front. Not to a button over the flight: the next Space or Enter flown would press it. */
function giveBack({ opener }: OpenWindow) {
  if (document.activeElement && document.activeElement !== document.body) return;
  const top = topWindow()?.el;
  const back = opener?.isConnected && isShown(opener) && (top ? top.contains(opener) : !!opener.closest('.start'));
  (back ? opener : top)?.focus({ preventScroll: true });
}

/** Where Tab goes among a window's controls: undefined where the browser's own step stays inside. */
export function tabWraps(at: number, count: number, back: boolean): number | undefined {
  if (at < 0) return back ? count - 1 : 0;
  if (back) return at === 0 ? count - 1 : undefined;
  return at === count - 1 ? 0 : undefined;
}

/** Tab and Shift+Tab stay in the window in front. The bug report, which keeps its keys to itself, calls it too. */
export function keepTab(e: KeyboardEvent) {
  const top = topWindow();
  if (e.key !== 'Tab' || e.defaultPrevented || !top) return;
  const items = focusables(top.el).filter((el) => el.tabIndex >= 0 && !skippedRadio(el));
  const at = document.activeElement;
  // On something between them that isn't a control (a box that scrolls): the browser's step, unless none is left that way.
  const between = at && at !== top.el && top.el.contains(at) && !items.includes(at as HTMLElement);
  const way = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  if (between && items.some((el) => at.compareDocumentPosition(el) & way)) return;
  const to = tabWraps(items.indexOf(at as HTMLElement), items.length, e.shiftKey);
  if (to === undefined && items.length) return;
  e.preventDefault();
  (items[to ?? 0] ?? top.el).focus();
}
/** Tab stops once in a group of radio buttons: at the one picked. */
function skippedRadio(el: HTMLElement) {
  return el instanceof HTMLInputElement && el.type === 'radio' && !el.checked && !!el.name
    && !!el.closest('[aria-modal]')?.querySelector(`input[type=radio][name="${CSS.escape(el.name)}"]:checked`);
}

const listeners = new Set<() => boolean>();
/** A setup's: true while it waits for a stick or a button. The controller then works no window. */
export function listensToPad(listening: () => boolean) {
  listeners.add(listening);
  if (getCurrentScope()) onScopeDispose(() => listeners.delete(listening));
}
export function padListenedTo(): boolean {
  for (const listening of listeners) if (listening()) return true;
  return false;
}
