// Standard gamepad menu navigation, Start pause binding, and controls-card pad metadata (extracted from App.vue).
import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import { findAircraft } from '@f-light/core/aircraft';
import { controlsByChannel, defaultMenuChannel, flownControls, STANDARD_START } from '@f-light/core/input';
import type { ControllerProfile } from '@f-light/core/profile';
import type { ConnectedPad } from '../input/gamepad';
import { selectedKnown } from '../input/knownControllers';
import { SwitchPress } from '../input/switchPress';
import { pressEscape } from '../platform/backButton';
import { moveInWindow, pressInWindow } from '../ui/controllerFocus';
import type StartMenu from '../ui/StartMenu.vue';
import { raw } from '../ui/live';
import { padListenedTo, topWindow } from '../ui/windows';
import { emaxE8PartsOf, hotasPartsOf, joyconPartsOf, pocketPartsOf, switchProPartsOf, xboxPartsOf } from '../ui/xboxParts';

const NAV_DEADZONE = 0.55;
/** A standard gamepad's A, B and d-pad. */
const MENU_BUTTONS = [0, 1, 12, 13, 14, 15];
/** Shows the focus as with the keyboard (App.vue's styles), until the page is pressed again. */
function markNav() {
  if ('padNav' in document.documentElement.dataset) return;
  document.documentElement.dataset.padNav = '';
  addEventListener('pointerdown', () => { delete document.documentElement.dataset.padNav; }, { capture: true, once: true });
}

export interface PadMenuNavDeps {
  pad: Ref<ConnectedPad | undefined>;
  padName: ComputedRef<string>;
  padConfig: ComputedRef<ControllerProfile | undefined>;
  mapping: ComputedRef<ControllerProfile['mapping'] | undefined>;
  startMenuUp: ComputedRef<boolean>;
  starting: Ref<boolean>;
  /** A note over the view or the menu with buttons of its own, if one is up. */
  padNote: Ref<HTMLElement | undefined>;
  controlsOpen: Ref<boolean>;
  flying: Ref<boolean>;
  inVr: Ref<boolean>;
  canReturn: ComputedRef<boolean>;
  flown: Ref<string | undefined>;
  flownDrone: ComputedRef<boolean>;
  cancelStart: () => void;
}

export function usePadMenuNav(deps: PadMenuNavDeps) {
  const startMenuRef = ref<InstanceType<typeof StartMenu>>();
  let lastPadBack = false;
  let lastPadConfirm = false;
  let padNavDir = '';
  let padNavNext = 0;
  let lastFront: unknown;
  /** The direction held since before what is in front came up: nothing till it is let go. */
  let letGo = false;
  /** The d-pad moved through the window in front, which shows what the controller does (WindowOptions.checks). */
  let steered = false;
  const radioSelect = new SwitchPress();
  /** A radio has no A button: its SD switch selects, on the channel where the controller database knows it to be. */
  const selectChannel = computed(() => {
    for (const [channel, name] of selectedKnown.value?.names ?? []) if (/^SD\b/i.test(name)) return channel;
    return undefined;
  });

  /** The selection screens are in front: controller sticks and A/B navigate them. */
  const menuNavActive = () => deps.startMenuUp.value && !deps.starting.value && !topWindow();

  /** On the selection screens over a paused run: a button can go back to the flight. */
  const backToFlight = () => menuNavActive() && deps.canReturn.value;

  /** The direction held, by the d-pad or else the left stick (roll and pitch of another controller than a standard one). */
  function direction(gp: Gamepad | null, dpadOnly: boolean): [dx: number, dy: number] {
    const held = (i: number) => Number(!!gp?.buttons[i]?.pressed);
    const dx = held(15) - held(14), dy = held(13) - held(12);
    if (dx || dy) return [dx, dx ? 0 : dy];
    if (dpadOnly) return [0, 0];
    let x = gp?.axes[0] ?? 0, y = gp?.axes[1] ?? 0;
    if (!gp && deps.mapping.value) { // its own sticks alone: the arrow keys fly too, and have their own use in a window
      const c = flownControls(raw.value, deps.mapping.value, {});
      [x, y] = [c.roll, c.pitch];
    }
    if (Math.max(Math.abs(x), Math.abs(y)) <= NAV_DEADZONE) return [0, 0];
    return Math.abs(x) >= Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)];
  }

  /** Each frame: the controller works what is in front, the topmost window or else the start menu; flying, only B, where nothing else is on it. */
  function padMenu(running: boolean) {
    const p = deps.pad.value;
    const gp = p?.standard ? navigator.getGamepads()[p.index] : null;
    // In VR the page's screens are not seen: its own menu reads the controller (stepVrPanels).
    const top = running || deps.inVr.value ? undefined : topWindow();
    const menu = !deps.inVr.value && menuNavActive() ? startMenuRef.value : undefined;
    const front = top ?? menu;
    if (front !== lastFront) {
      // What is still held was meant for what was in front before.
      lastFront = front;
      letGo = true;
      steered = false;
    }
    const checks = !!top?.options.checks;
    if (checks && gp && (gp.axes.some((v) => Math.abs(v) > NAV_DEADZONE) || gp.buttons.some((b, i) => b.pressed && !MENU_BUTTONS.includes(i)))) steered = false;
    /** The window takes what the controller does: no setup waits for it, or tries it. */
    const works = !top || (!padListenedTo() && (!checks || steered));

    const backDown = !!gp?.buttons[1]?.pressed;
    if (backDown && !lastPadBack) {
      if (top) { if (works) pressEscape(); }
      else if (menu) {
        if (!menu.goBack() && deps.canReturn.value) deps.flying.value = true;
      } else if (deps.starting.value && !running) {
        deps.cancelStart();
      } else if (deps.inVr.value && backToFlight()) {
        deps.flying.value = true;
      } else if (running && p && defaultMenuChannel(deps.mapping.value, p, 1) !== null) {
        deps.flying.value = false;
      }
    }
    lastPadBack = backDown;

    const confirmDown = !!gp?.buttons[0]?.pressed, channel = selectChannel.value;
    const switched = radioSelect.read(channel === undefined ? undefined : raw.value[channel], performance.now());
    // Where the controller is tried, A counts as it is let go: what it starts may wait for a button.
    const confirmed = (checks ? !confirmDown && lastPadConfirm : confirmDown && !lastPadConfirm) || (switched && !checks);
    lastPadConfirm = confirmDown;
    if (confirmed && works) {
      if (top) { markNav(); pressInWindow(top.el); }
      else menu?.confirm(deps.padNote.value);
    }

    const [dx, dy] = front && p && !(top && padListenedTo()) ? direction(gp ?? null, checks) : [0, 0];
    const key = dx || dy ? `${dx},${dy}` : '';
    if (!key) { padNavDir = ''; letGo = false; return; }
    const now = performance.now();
    if (letGo || (key === padNavDir && now < padNavNext)) return;
    padNavNext = now + (key === padNavDir ? 160 : 380);
    padNavDir = key;
    markNav();
    if (top) {
      steered = true;
      top.options.moved?.();
      moveInWindow(top.el, dx, dy);
    } else menu!.navigate(dx, dy, deps.padNote.value);
  }

  /** Start's raw channel when it opens the menu by default (defaultMenuChannel). In VR, where the
   *  page's pause button is not seen, also when it only arms (the known setups) and no drone is flown. */
  function startChannel() {
    const p = deps.pad.value;
    if (!p) return null;
    const m = deps.mapping.value;
    const channel = defaultMenuChannel(m, p);
    if (channel !== null || !deps.inVr.value || !p.standard || !m || m.menu || deps.flownDrone.value) return channel;
    const start = p.axes + STANDARD_START;
    return controlsByChannel(m).get(start)?.every((name) => name === 'arm') ? start : null;
  }

  watch(deps.flying, () => { deps.controlsOpen.value = false; });

  /** The controller for the card of what each part does: its Start with the menu it opens by default. */
  const cardPad = computed(() => {
    const p = deps.pad.value, m = deps.mapping.value;
    if (!p || !m) return undefined;
    const start = defaultMenuChannel(m, p);
    const kind = deps.padConfig.value?.type ?? p.info.type;
    return {
      name: deps.padName.value, axes: p.axes,
      parts: xboxPartsOf(p, kind), hotas: hotasPartsOf(), joycon: joyconPartsOf(p, kind), switchPro: switchProPartsOf(p, kind), pocket: pocketPartsOf(kind), emaxE8: emaxE8PartsOf(kind),
      mapping: start === null ? m : { ...m, menu: { channel: start, rest: 0, min: 0, max: 1, sign: 1 as const } },
    };
  });

  const flownKind = computed(() => {
    const category = deps.flown.value ? findAircraft(deps.flown.value)?.category : undefined;
    return category === 'drone' ? 'drones' : category === 'helicopter' ? 'helicopter' : 'airplanes';
  });

  /** Whether a gamepad's Start pauses, by default or as the player set it. */
  function startPauses() {
    const p = deps.pad.value;
    return !!p?.standard && (startChannel() !== null || deps.mapping.value?.menu?.channel === p.axes + STANDARD_START);
  }

  /** Start on a standard gamepad, 1 while held, when it opens the menu (startChannel); undefined otherwise. */
  function padStart() {
    const p = deps.pad.value;
    const channel = startChannel();
    if (!p || channel === null) return undefined;
    return navigator.getGamepads()[p.index]?.buttons[channel - p.axes]?.pressed ? 1 : 0;
  }

  return {
    startMenuRef,
    menuNavActive,
    backToFlight,
    padMenu,
    cardPad,
    flownKind,
    startPauses,
    padStart,
  };
}
