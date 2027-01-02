// Gamepad connection, keyboard/touch detection, calibration flow, and controller prompts (extracted from App.vue).
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch, watchEffect, type Ref } from 'vue';
import { correctedSticks } from '@f-light/core/controllers/defaults';
import type { PowerNow } from '@f-light/core/power';
import { mappingInMode, type ControllerProfile, type Profile } from '@f-light/core/profile';
import { layoutOf } from '@f-light/core/telemetry';
import { t } from '../i18n';
import { useGamepad } from '../input/gamepad';
import { typing } from '../input/keyboard';
import { knownFor } from '../input/knownControllers';
import { isHeadset, prefersTouch } from '../platform/device';
import { browserSummary, reportError, track } from '../platform/telemetry';
import { browserAdvice } from '../ui/browserAdvice';
import { knownModelName, savedControllerLabel } from '../ui/controllerName';
import { inputLabel } from '../ui/inputLabel';
import { flapsInput, keyHints, keyLabel } from '../ui/keyHints';
import { useStripTime } from '../ui/stripTime';

/** Seconds the note about a new controller stays before it goes as with Later: one that flies at once, and one that needs the player. */
export const READY_SECONDS = 4, SETUP_SECONDS = 12;
/** Seconds the headset notice stays before it closes by itself. */
const HEADSET_TIP_SECONDS = 10;

export interface ControllersDeps {
  profile: Ref<Profile>;
  loaded: Ref<boolean>;
  welcomeUp: Ref<boolean>;
  flying: Ref<boolean>;
  editingLayout: Ref<boolean>;
  inVr: () => boolean;
  powerNow: () => PowerNow;
  save: () => void;
  /** The note about the new controller can be seen now, and nobody is busy with it. */
  noteSeen: () => boolean;
}

export function useControllers(deps: ControllersDeps) {
  const calibrating = ref(false);
  const laterFor = reactive(new Set<string>()); // controllers whose calibration prompt was put off

  const {
    pad, pads, select: selectPad, active: padActive, config: padConfig, mapping, name: padName, source: padSource,
    known: padKnown, flown: flownPad, selectedPad,
  } = useGamepad(deps.profile, deps.powerNow);

  // That controller went away: its setup closes. One connecting while the setup waits for it opens it.
  watch(() => pad.value?.id, (id, was) => { if (was && id !== was) calibrating.value = false; });
  const radioActive = computed(() => padActive.value);

  // On a computer the keys are shown on screen and can be changed in the settings; on phones
  // and headsets too, once one of them is pressed (a keyboard is connected): a phone's volume
  // buttons and its own keyboard, in a text field, press keys as well.
  const onComputer = ref(!prefersTouch() && !isHeadset());
  // Only a real key: the back button presses Esc for the game (platform/backButton.ts).
  const keyPressed = (e: KeyboardEvent) => {
    if (!e.isTrusted || typing(e) || !Object.values(deps.profile.value.keys).includes(e.code)) return;
    onComputer.value = true;
    removeEventListener('keydown', keyPressed);
  };
  if (!onComputer.value) addEventListener('keydown', keyPressed);
  watchEffect(() => { keyHints.value = onComputer.value ? deps.profile.value.keys : null; });
  watchEffect(() => {
    const lever = radioActive.value ? mapping.value?.flaps : undefined, key = deps.profile.value.keys.flapsDown;
    flapsInput.value = lever && pad.value ? inputLabel(lever, pad.value.axes) : onComputer.value && key ? keyLabel(key) : '';
  });

  // A controller with no calibration yet: new, or the first time the game is opened with it.
  const suggestCalibration = computed(() =>
    deps.loaded.value && !deps.welcomeUp.value && !!pad.value && (!mapping.value || !!padKnown.value) && !calibrating.value
    && !deps.editingLayout.value && !laterFor.has(pad.value.key));
  // A controller the database knows (docs/CONTROLLER_DB.md, "At runtime"): it flies with the
  // known setup at once and the prompt asks to check it; a guess opens the setup from it.
  const knownPrompt = computed(() => {
    const k = padKnown.value;
    if (!k) return { title: t.newController(padName.value), text: t.setUpLater };
    const name = k.template ? padName.value : knownModelName(k.match);
    if (!k.flies) return { title: t.knownController.guess(name), text: t.knownController.guessNote };
    const as = k.template ? 'standard' : k.match.reasons.some((r) => r.startsWith('-')) ? 'close' : 'exact';
    return { title: t.knownController.ready(name), text: t.knownController[as] };
  });
  /** Later: not asked again on this visit. Nothing is saved. */
  const putOff = () => { laterFor.add(pad.value!.key); };
  const noteTime = useStripTime(
    () => (suggestCalibration.value ? { key: pad.value!.key, seconds: padKnown.value?.flies ? READY_SECONDS : SETUP_SECONDS } : undefined),
    deps.noteSeen, putOff,
  );

  // A controller with known problems in this browser that another browser or the desktop app
  // avoids (the database's issues): said once per controller and visit, after the setup prompt.
  const adviceSeen = reactive(new Set<string>());
  /** A headset's flat browser with no controller: how to fly, once a visit (the remotes fly only in VR). */
  const headsetTipSeen = ref(false);
  const headsetTip = computed(() => isHeadset() && deps.flying.value && !deps.inVr() && !pad.value && !headsetTipSeen.value);
  let headsetTipTimer: ReturnType<typeof setTimeout> | undefined;
  watch(headsetTip, (shown) => {
    clearTimeout(headsetTipTimer);
    if (shown) headsetTipTimer = setTimeout(() => { headsetTipSeen.value = true; }, HEADSET_TIP_SECONDS * 1000);
  });
  const padAdvice = computed(() => {
    const p = pad.value;
    if (!deps.loaded.value || deps.welcomeUp.value || !p || adviceSeen.has(p.key) || suggestCalibration.value || calibrating.value) return null;
    return browserAdvice(knownFor(p, deps.profile.value.stickMode)?.match.model.id ?? null, p.key);
  });

  /** With the connected controller's own name, to list it by while it is unplugged. */
  function withProduct(c: ControllerProfile): ControllerProfile {
    const product = pad.value?.info.name;
    return product ? { ...c, product } : c;
  }

  /** Keeps the known setup as the player's own, without opening the setup. */
  function keepKnown() {
    const p = pad.value;
    const c = padConfig.value;
    if (!p || !c?.mapping) return;
    deps.profile.value.controllers[p.calibration] = withProduct(c);
    deps.save();
  }

  /** Opens the setup of that connected controller (from the welcome or another's setup). */
  async function setUpController(index: number) {
    calibrating.value = false; // closed first, so the setup opens anew with that one's draft
    selectPad(index);
    await nextTick();
    calibrating.value = true;
  }

  function saveCalibration(controller: ControllerProfile, stay: boolean) {
    const p = pad.value; // the dialog is only open while the controller is connected
    const key = p.calibration;
    // Sticks the player had to put right in a setup the game knew: that known setup is likely wrong.
    const usual = knownFor(p, deps.profile.value.stickMode), saved = mappingInMode(controller, deps.profile.value.stickMode);
    const corrected = usual?.flies && saved ? correctedSticks(usual.profile.mapping!, saved) : [];
    if (corrected.length) {
      reportError({ level: 'warning', code: 'known_setup_corrected', message: `${usual!.match.mapping.id}: ${corrected.join(', ')}`, source: p.key });
    }
    deps.profile.value.controllers[key] = withProduct(controller);
    selectPad(p.index);
    if (!stay) calibrating.value = false;
    track({
      type: 'controller_saved', key: p.key, controllerType: controller.type,
      name: controller.name, layout: controller.mapping && layoutOf(controller.mapping),
      stickMode: controller.mode,
      // What the same controller's channels depend on, for guessing them for other players.
      id: p.id, browser: browserSummary(), standard: p.standard, axes: p.axes, buttons: p.buttons,
    });
    deps.save(); // the flight goes on where it was
  }

  /** Settings > Controls: another saved (or pasted) calibration for the connected controller. Its own name stays. */
  function useController(c: ControllerProfile) {
    const key = pad.value.calibration; // the button is only enabled while a controller is connected
    const name = deps.profile.value.controllers[key]?.name;
    const { name: _, product: __, ...rest } = c;
    deps.profile.value.controllers[key] = withProduct(name ? { ...rest, name } : rest);
    deps.save();
  }

  // Adopt a model-only setup on first connection, including after a legacy cloud download.
  watch([pad, deps.loaded, () => deps.profile.value.controllers], ([p, ready, controllers]) => {
    if (!ready || !p) return;
    const saved = controllers[p.calibration];
    const legacy = controllers[p.key];
    if (!saved && legacy) {
      controllers[p.calibration] = withProduct(legacy);
      delete controllers[p.key];
      deps.save();
    } else if (saved && !saved.product && p.info.name) {
      controllers[p.calibration] = withProduct(saved);
      deps.save();
    }
  });

  /** The other saved, calibrated controllers, to copy a setup from in the controller dialog. */
  const otherControllers = computed(() => Object.entries(deps.profile.value.controllers)
    .filter(([key, c]) => key !== pad.value?.calibration && c.mapping)
    .map(([key, c]) => ({ key, label: savedControllerLabel(key, c).title, profile: c }))
    .sort((a, b) => a.label.localeCompare(b.label)));

  /** Settings > Controls: a controller file read in, saved under its model. */
  function importController(key: string, controller: ControllerProfile) {
    deps.profile.value.controllers[key] = controller;
    deps.save();
  }
  function deleteController(key: string) {
    delete deps.profile.value.controllers[key];
    deps.save();
  }

  onBeforeUnmount(() => {
    removeEventListener('keydown', keyPressed);
    clearTimeout(headsetTipTimer);
  });

  return {
    calibrating,
    putOff,
    noteTime,
    onComputer,
    adviceSeen,
    headsetTipSeen,
    headsetTip,
    pad,
    pads,
    selectPad,
    padActive,
    padConfig,
    mapping,
    padName,
    padSource,
    padKnown,
    flownPad,
    selectedPad,
    radioActive,
    suggestCalibration,
    knownPrompt,
    padAdvice,
    keepKnown,
    setUpController,
    saveCalibration,
    useController,
    otherControllers,
    importController,
    deleteController,
  };
}
