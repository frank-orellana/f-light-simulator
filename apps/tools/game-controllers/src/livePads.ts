// Connected controllers for the dev screen, read every frame on their own (the game is not
// running here), and a controller-only way round the screen: d-pad or left stick moves the
// focus, A presses, B goes back (TODO.md, "Controller-first menus").
import { onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { controllerKey, describeController, type ControllerInfo } from '@f-light/core/controllerInfo';
import { readRaw } from '@f-light/core/input';
import { eachFrame } from '@web/platform/eachFrame';

export interface LivePad {
  index: number;
  id: string;
  key: string;
  info: ControllerInfo;
  standard: boolean;
  axes: number;
  buttons: number;
}

/** Only a controller detected as a gamepad, in the standard layout, moves the focus. */
export const movesFocus = (p: Pick<LivePad, 'standard' | 'info'>) => p.standard && p.info.type === 'gamepad';

export interface PadNav {
  /** Pads whose inputs are being captured: they do not move the focus. */
  paused: Set<number>;
  /** The pad the open controller page reads live: it is being set up, so it moves nothing. */
  shown: number | null;
  back: () => void;
}

const FOCUSABLE = 'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea, a[href], [tabindex="0"]';

function moveFocus(step: 1 | -1) {
  const all = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((e) => e.offsetParent !== null);
  if (!all.length) return;
  const i = all.indexOf(document.activeElement as HTMLElement);
  const next = all[(i + step + all.length) % all.length];
  next.focus();
  next.scrollIntoView({ block: 'nearest' });
}

/** Left and right on a focused select pick the previous or next option. */
function stepSelect(step: 1 | -1) {
  const el = document.activeElement;
  if (!(el instanceof HTMLSelectElement)) return false;
  const i = Math.min(Math.max(el.selectedIndex + step, 0), el.options.length - 1);
  if (i !== el.selectedIndex) {
    el.selectedIndex = i;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return true;
}

export function useLivePads(nav: PadNav) {
  const pads = shallowRef<LivePad[]>([]);
  const held = new Map<number, Set<string>>();

  /** Raw values by Gamepad.index, new every frame: only what shows them re-renders. */
  const values = shallowRef(new Map<number, number[]>());

  const navigate = (p: LivePad, v: number[]) => {
    // Only a gamepad moves the focus: a radio or a flight stick read as standard (a radio over
    // Bluetooth on Android) would move it with every stick and change the dropdown in focus.
    if (!movesFocus(p)) return;
    const b = (i: number) => (v[p.axes + i] ?? 0) > 0.5;
    const now = new Set<string>();
    if (b(12) || v[1] < -0.7) now.add('up');
    if (b(13) || v[1] > 0.7) now.add('down');
    if (b(14) || v[0] < -0.7) now.add('left');
    if (b(15) || v[0] > 0.7) now.add('right');
    if (b(0)) now.add('a');
    if (b(1)) now.add('b');
    // Held while it was paused, it is not a new press once it moves the focus again.
    if (nav.paused.has(p.index) || nav.shown === p.index) { held.set(p.index, now); return; }
    const before = held.get(p.index) ?? new Set();
    held.set(p.index, now); // before anything is pressed: a press that fails is not pressed again each frame
    for (const k of now) {
      if (before.has(k)) continue;
      if (k === 'up') moveFocus(-1);
      else if (k === 'down') moveFocus(1);
      else if (k === 'left') { if (!stepSelect(-1)) moveFocus(-1); }
      else if (k === 'right') { if (!stepSelect(1)) moveFocus(1); }
      else if (k === 'a') (document.activeElement as HTMLElement | null)?.click();
      else if (k === 'b') nav.back();
    }
  };

  const tick = () => {
    const list = navigator.webdriver ? [] : Array.from(navigator.getGamepads?.() ?? []).filter((g): g is Gamepad => !!g);
    const now = pads.value;
    if (list.length !== now.length || list.some((g, i) => g.id !== now[i].id || g.index !== now[i].index)) {
      pads.value = list.map((g) => ({
        index: g.index, id: g.id, key: controllerKey(g.id),
        info: describeController({ id: g.id, index: g.index, mapping: g.mapping, axes: g.axes.length, buttons: g.buttons.length }),
        standard: g.mapping === 'standard', axes: g.axes.length, buttons: g.buttons.length,
      }));
    }
    const read = new Map(list.map((g) => [g.index, readRaw(g)]));
    values.value = read;
    for (const p of pads.value) navigate(p, read.get(p.index) ?? []);
  };
  let end: (() => void) | undefined;
  onMounted(() => { end = eachFrame(tick); });
  onBeforeUnmount(() => end?.());
  return { pads, values };
}
