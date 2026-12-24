// Gamepads, flight sticks, wheels and radios connected through the browser's Gamepad API.
// Every connected controller that has been set up flies, combined like the other sources
// (sticks add up, throttle takes the highest). One of them is selected: the one the settings,
// the calibration and the raw channels are about.
import { computed, ref, shallowRef, watchEffect, type Ref } from 'vue';
import { controllerKey, describeController, type ControllerInfo } from '@f-light/core/controllerInfo';
import type { AircraftScale } from '@f-light/core/aircraft';
import {
  AUX_NAMES, CONTROL_NAMES, DigitalSticks, flownControls, InputArbiter, isNudgePair, isTwoWay, LeverNudge, NEUTRAL, rampsLikeKeys,
  readRaw, readThrottle, resetSteps, setStep,
  type AuxName, type ControlName, type Controls, type SourceReading, type SwitchSteps,
} from '@f-light/core/input';
import { KeptPower } from '@f-light/core/power';
import { calibrationKey, mappingInMode, type Profile } from '@f-light/core/profile';
import { track } from '../platform/telemetry';
import { defaultControllerName, knownModelName } from '../ui/controllerName';
import { raw } from '../ui/live';
import { knownFor, selectedKnown, system } from './knownControllers';
import type { InputSource } from './sources';

export interface ConnectedPad {
  id: string; // Gamepad.id, as this browser words it: shown to the player, never a key
  key: string; // model for the database and telemetry
  calibration: string; // platform and connection specific
  index: number;
  info: ControllerInfo;
  /** As the browser lays it out: its standard gamepad or not, and how many axes and buttons. */
  standard: boolean;
  axes: number;
  buttons: number;
}

const NO_RAW: number[] = [];
const NO_READINGS: readonly SourceReading[] = [];
const RAMP_AXES = ['roll', 'pitch', 'yaw'] as const;

function hasPadIndex(list: readonly Gamepad[], index: number): boolean {
  for (let i = 0; i < list.length; i++) if (list[i].index === index) return true;
  return false;
}
function findPad(list: readonly ConnectedPad[], index: number): ConnectedPad | undefined {
  for (let i = 0; i < list.length; i++) if (list[i].index === index) return list[i];
  return undefined;
}

/** The connected controllers, the selected one with its saved config, and the input source. */
export function useGamepad(
  profile: Ref<Profile>,
  /** The size of the airplane flown, null for other aircraft: power on a stick that springs back depends on it. */
  airplane: () => AircraftScale | null,
  /** The flight runs, not paused. */
  running: () => boolean,
  /** Power on buttons moves as on the keys: whether it springs back to the middle now. */
  sprung: () => boolean,
) {
  const pads = shallowRef<ConnectedPad[]>([]);
  /** The selected controller's Gamepad.index; missing or gone: the first connected. */
  const selected = ref<number>();
  const pad = computed(() => pads.value.find((p) => p.index === selected.value) ?? pads.value[0] ?? null);

  /** What the player saved for its model. */
  const savedOf = (p: ConnectedPad) => profile.value.controllers[p.calibration] ?? profile.value.controllers[p.key];
  /** Its known setup from the controller database, while the player has not set it up. */
  const knownOf = (p: ConnectedPad) => (savedOf(p)?.mapping ? null : knownFor(p, profile.value.stickMode));
  /** Its config: the saved one; else a known setup that flies at once (until the player saves). */
  const configOf = (p: ConnectedPad) => {
    const saved = savedOf(p);
    const known = knownOf(p);
    return known?.flies ? { ...known.profile, ...(saved?.name && { name: saved.name }) } : saved;
  };
  const mappingOf = (p: ConnectedPad) => mappingInMode(configOf(p), profile.value.stickMode);
  const nameOf = (p: ConnectedPad) => {
    const known = knownOf(p);
    return configOf(p)?.name ?? (known && !known.template ? knownModelName(known.match) : defaultControllerName(p.info, p.key, p.index, configOf(p)?.type));
  };

  /** The selected controller's saved config for its model, if any. */
  const config = computed(() => (pad.value ? configOf(pad.value) : undefined));
  /** As flown in the pilot's mode. Set once calibrated; without it the controller gives no input. */
  const mapping = computed(() => (pad.value ? mappingOf(pad.value) : undefined));
  /** The selected controller's known setup, while it is not set up: one that flies (check it)
   *  or a guess (calibrate, starting from it). */
  const known = computed(() => (pad.value ? knownOf(pad.value) : null));
  // The setup screens show the maker's names and known issues of the selected controller.
  watchEffect(() => { selectedKnown.value = pad.value ? knownFor(pad.value, profile.value.stickMode) : null; });
  /** The name the player gave it, else one made from what the browser reports. */
  const name = computed(() => (pad.value ? nameOf(pad.value) : ''));
  /** Every connected controller, for picking one in the settings. */
  const list = computed(() => pads.value.map((p) => ({ index: p.index, id: p.id, name: nameOf(p), ready: !!mappingOf(p) })));
  /** Some connected controller is set up and flying. */
  const active = computed(() => pads.value.some((p) => !!mappingOf(p)));

  /** Notices controllers being connected, unplugged or swapped. */
  const samePad = (g: Gamepad, p: ConnectedPad) => g.id === p.id && g.index === p.index
    && g.axes.length === p.axes && g.buttons.length === p.buttons && (g.mapping === 'standard') === p.standard;
  function detect(gamepads: Gamepad[]) {
    const now = pads.value;
    if (gamepads.length === now.length && gamepads.every((g, i) => samePad(g, now[i]))) return;
    pads.value = gamepads.map((g) => {
      const known = now.find((p) => samePad(g, p));
      if (known) return known;
      const info = describeController({ id: g.id, index: g.index, mapping: g.mapping, axes: g.axes.length, buttons: g.buttons.length });
      const added: ConnectedPad = {
        id: g.id, key: controllerKey(g.id), index: g.index, info,
        calibration: calibrationKey(controllerKey(g.id), system.platform + '-' + system.os,
          g.id, g.mapping, g.axes.length, g.buttons.length),
        standard: g.mapping === 'standard', axes: g.axes.length, buttons: g.buttons.length,
      };
      track({
        type: 'controller_seen', key: added.key, id: g.id,
        vendorId: info.vendorId, productId: info.productId, detectedType: info.type,
        relay: info.relay?.firmware,
      });
      // A new controller with no setup yet becomes the selected one: the game offers to set it up.
      if (!savedOf(added)?.mapping) selected.value = g.index;
      return added;
    });
  }

  /**
   * An automated browser (Playwright, a headless test) sees the real controllers on the
   * desk, which would fly the aircraft and open set-up prompts: it gets none.
   */
  const automated = navigator.webdriver === true;
  const readings: SourceReading[] = [];
  const gamepads: Gamepad[] = [];
  const arbiter = new InputArbiter();
  /** Each controller's stepping switches (buttons), by Gamepad.index. */
  const steps = new Map<number, SwitchSteps>();
  /** Each controller's d-pad (hat) sticks, ramping like the keys, by Gamepad.index. */
  const ramps = new Map<number, DigitalSticks>();
  /** Each controller's levers on two buttons (the collective), nudged up and down, by Gamepad.index. */
  const nudges = new Map<number, LeverNudge>();
  /** Each controller's power on a stick that springs back or on buttons, by Gamepad.index. */
  const powers = new Map<number, KeptPower>();
  const boundSets = new Map<number, Set<ControlName>>();
  const readingSlots = new Map<number, { id: string; controls: Controls; bound: Set<ControlName> }>();
  const source: InputSource & { setSwitch(name: AuxName, value: number): void } = {
    read(dt: number) {
      // Browsers only list a controller after a button or stick moves on the page.
      gamepads.length = 0;
      const rawPads = automated ? null : navigator.getGamepads?.();
      if (rawPads) {
        for (let i = 0; i < rawPads.length; i++) {
          const g = rawPads[i];
          if (g) gamepads.push(g);
        }
      }
      detect(gamepads);
      for (const index of steps.keys()) {
        if (!hasPadIndex(gamepads, index)) {
          steps.delete(index); ramps.delete(index); nudges.delete(index); powers.delete(index);
          boundSets.delete(index); readingSlots.delete(index);
        }
      }
      readings.length = 0;
      let shown: number[] = NO_RAW;
      for (let gi = 0; gi < gamepads.length; gi++) {
        const g = gamepads[gi];
        const p = findPad(pads.value, g.index);
        if (!p) continue;
        const values = readRaw(g);
        if (p === pad.value) shown = values;
        const m = mappingOf(p);
        if (!steps.has(g.index)) {
          const bound = new Set<ControlName>();
          steps.set(g.index, {});
          ramps.set(g.index, new DigitalSticks());
          nudges.set(g.index, new LeverNudge());
          powers.set(g.index, new KeptPower());
          boundSets.set(g.index, bound);
          readingSlots.set(g.index, { id: `pad-${g.index}`, controls: NEUTRAL, bound });
        }
        if (!m) continue;
        const c = flownControls(values, m, steps.get(g.index)!);
        const ramp = ramps.get(g.index)!;
        // Only d-pads and pairs of buttons ramp; sticks, wheels and pedals read as they are.
        for (let ai = 0; ai < RAMP_AXES.length; ai++) {
          const axis = RAMP_AXES[ai];
          if (rampsLikeKeys(m[axis], g.axes.length)) c[axis] = ramp.read(axis, c[axis], dt);
        }
        for (const name of AUX_NAMES) {
          const b = m[name];
          if (!b?.opposite || !isNudgePair(name, b, g.axes.length)) continue;
          const v = nudges.get(g.index)!.read(name, readThrottle(values, b) > 0.5, readThrottle(values, b.opposite) > 0.5, dt);
          c.aux = { ...c.aux, [name]: v };
        }
        const power = powers.get(g.index)!;
        if (m.throttle && isTwoWay(m.throttle)) {
          c.throttle = power.step(values, m.throttle, running() ? dt : 0, profile.value.keyRates.throttle, sprung());
        } else if (m.throttle && (m.throttle.stays ? airplane() === 'fullSize' : m.throttle.fromRest && airplane())) {
          c.throttle = power.read(values, m.throttle, dt, running());
          if (power.brake) c.aux = { ...c.aux, brake: Math.max(power.brake, c.aux?.brake ?? 0) };
        }
        const bound = boundSets.get(g.index)!;
        bound.clear();
        for (const name of CONTROL_NAMES) if (m[name]) bound.add(name);
        const slot = readingSlots.get(g.index)!;
        slot.controls = c;
        readings.push(slot);
      }
      if (shown !== raw.value) raw.value = shown; // the selected controller's, also shown while calibrating
      if (!readings.length) {
        arbiter.read(NO_READINGS);
        return null;
      }
      return arbiter.read(readings);
    },
    /** What buttons put somewhere goes back, as the keys' does: the flaps, a brake, the collective. */
    reset() {
      for (const s of steps.values()) resetSteps(s);
      for (const index of nudges.keys()) nudges.set(index, new LeverNudge());
      for (const index of powers.keys()) powers.set(index, new KeptPower());
    },
    /** The game moves a switch itself: the buttons that step it go on from there. */
    setSwitch(name, value) {
      for (const p of pads.value) {
        const m = mappingOf(p), s = steps.get(p.index);
        if (m && s) setStep(s, m, name, value);
      }
    },
  };

  /** The controller flying: the one whose stick moved last, as last read. */
  const flown = () => gamepads.find((g) => arbiter.active === `pad-${g.index}`);
  /** The selected one, set up or not. */
  const selectedPad = () => gamepads.find((g) => g.index === pad.value?.index);

  const select = (index: number) => {
    selected.value = index;
    arbiter.claim(`pad-${index}`);
  };

  return { pad, pads: list, select, active, config, mapping, name, source, known, flown, selectedPad };
}
