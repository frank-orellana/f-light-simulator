// Standard gamepad menu navigation, Start pause binding, and controls-card pad metadata (extracted from App.vue).
import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import { findAircraft } from '@f-light/core/aircraft';
import { controlsByChannel, defaultMenuChannel, STANDARD_START, type Controls } from '@f-light/core/input';
import type { ControllerProfile } from '@f-light/core/profile';
import type { ConnectedPad } from '../input/gamepad';
import { selectedKnown } from '../input/knownControllers';
import { SwitchPress } from '../input/switchPress';
import type StartMenu from '../ui/StartMenu.vue';
import type UsageBar from '../ui/UsageBar.vue';
import { raw } from '../ui/live';
import type VrChoice from '../ui/VrChoice.vue';
import { emaxE8PartsOf, hotasPartsOf, joyconPartsOf, pocketPartsOf, switchProPartsOf, xboxPartsOf } from '../ui/xboxParts';

const NAV_DEADZONE = 0.55;

export interface PadMenuNavDeps {
  pad: Ref<ConnectedPad | undefined>;
  padName: ComputedRef<string>;
  padConfig: ComputedRef<ControllerProfile | undefined>;
  mapping: ComputedRef<ControllerProfile['mapping'] | undefined>;
  startMenuUp: ComputedRef<boolean>;
  welcomeUp: Ref<boolean>;
  starting: Ref<boolean>;
  settingsOpen: Ref<boolean>;
  calibrating: Ref<boolean>;
  setupFor: Ref<string | null>;
  controlsOpen: Ref<boolean>;
  flying: Ref<boolean>;
  /** In VR or in the window is asked, over the flight (VrChoice). */
  vrAsk: Ref<boolean>;
  inVr: Ref<boolean>;
  canReturn: ComputedRef<boolean>;
  raceDone: ComputedRef<boolean>;
  trainingComplete: ComputedRef<boolean>;
  missionDone: ComputedRef<boolean>;
  flown: Ref<string | undefined>;
  flownDrone: ComputedRef<boolean>;
  cancelStart: () => void;
}

export function usePadMenuNav(deps: PadMenuNavDeps) {
  const startMenuRef = ref<InstanceType<typeof StartMenu>>();
  const vrChoiceRef = ref<InstanceType<typeof VrChoice>>();
  const usageBarRef = ref<InstanceType<typeof UsageBar>>();
  let lastPadBack = false;
  let lastPadConfirm = false;
  let padNavDir = '';
  let padNavNext = 0;
  const radioSelect = new SwitchPress();
  /** A radio has no A button: its SD switch selects, on the channel where the controller database knows it to be. */
  const selectChannel = computed(() => {
    for (const [channel, name] of selectedKnown.value?.names ?? []) if (/^SD\b/i.test(name)) return channel;
    return undefined;
  });

  /** Selection screens are active and no modal covers them: controller sticks and A/B navigate them. */
  const menuNavActive = () => deps.startMenuUp.value && !deps.welcomeUp.value && !deps.starting.value
    && !deps.settingsOpen.value && !deps.calibrating.value && !deps.setupFor.value;

  /** On the selection screens over a paused run, with no setup or settings open: a button can
   *  go back to the flight. */
  const backToFlight = () => deps.startMenuUp.value && !deps.welcomeUp.value && !deps.starting.value
    && deps.canReturn.value && !deps.settingsOpen.value && !deps.calibrating.value && !deps.setupFor.value;

  function padMenu(running: boolean, input: Controls) {
    const p = deps.pad.value;
    const gp = p?.standard ? navigator.getGamepads()[p.index] : null;
    // In VR the page's screens are not seen: its own menu reads the controller (stepVrPanels).
    const nav = menuNavActive() && !deps.inVr.value;
    const asked = deps.flying.value && deps.vrAsk.value ? vrChoiceRef.value : undefined;
    const menu = asked ?? (nav ? startMenuRef.value : undefined), bar = usageBarRef.value?.root;
    const backDown = !!gp?.buttons[1]?.pressed;
    if (backDown && !lastPadBack) {
      if (asked) deps.flying.value = false;
      else if (nav) {
        if (!startMenuRef.value?.goBack() && deps.canReturn.value) deps.flying.value = true;
      } else if (deps.starting.value && !running) {
        deps.cancelStart();
      } else if (deps.inVr.value && backToFlight()) {
        deps.flying.value = true;
      } else if (running && !deps.calibrating.value && p && defaultMenuChannel(deps.mapping.value, p, 1) !== null) {
        deps.flying.value = false;
      }
    }
    lastPadBack = backDown;

    const confirmDown = !!gp?.buttons[0]?.pressed, channel = selectChannel.value;
    const switched = radioSelect.read(channel === undefined ? undefined : raw.value[channel], performance.now());
    if ((confirmDown && !lastPadConfirm) || switched) {
      if (menu) menu.confirm(bar);
      else if (!deps.inVr.value && deps.flying.value && (deps.raceDone.value || deps.trainingComplete.value || deps.missionDone.value) && !deps.settingsOpen.value && !deps.calibrating.value) {
        (document.activeElement as HTMLElement | null)?.click();
      }
    }
    lastPadConfirm = confirmDown;

    if (!menu || !p) {
      padNavDir = '';
      return;
    }
    let dx = 0, dy = 0;
    if (gp) {
      if (gp.buttons[14]?.pressed) dx = -1;
      else if (gp.buttons[15]?.pressed) dx = 1;
      if (gp.buttons[12]?.pressed) dy = -1;
      else if (gp.buttons[13]?.pressed) dy = 1;
      if (!dx && !dy) {
        const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
        if (Math.abs(ax) > NAV_DEADZONE || Math.abs(ay) > NAV_DEADZONE) {
          if (Math.abs(ax) >= Math.abs(ay)) dx = ax > 0 ? 1 : -1;
          else dy = ay > 0 ? 1 : -1;
        }
      }
    } else if (Math.abs(input.roll) > NAV_DEADZONE || Math.abs(input.pitch) > NAV_DEADZONE) {
      if (Math.abs(input.roll) >= Math.abs(input.pitch)) dx = input.roll > 0 ? 1 : -1;
      else dy = input.pitch > 0 ? 1 : -1;
    }
    const key = dx || dy ? `${dx},${dy}` : '';
    if (!key) {
      padNavDir = '';
      return;
    }
    const now = performance.now();
    if (key !== padNavDir) {
      padNavDir = key;
      padNavNext = now + 380;
      menu.navigate(dx, dy, bar);
    } else if (now >= padNavNext) {
      padNavNext = now + 160;
      menu.navigate(dx, dy, bar);
    }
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
    vrChoiceRef,
    usageBarRef,
    menuNavActive,
    backToFlight,
    padMenu,
    cardPad,
    flownKind,
    startPauses,
    padStart,
  };
}
