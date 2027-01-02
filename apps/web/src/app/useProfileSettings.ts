// Profile setting mutators and OSD layout editor state/handlers (extracted from App.vue).
import { computed, ref, type Ref } from 'vue';
import { AIRCRAFT, findAircraft, isFlyable, type AircraftCategory } from '@f-light/core/aircraft';
import type { StickMode } from '@f-light/core/input';
import type { KeyBindings, KeyRates } from '@f-light/core/keys';
import type { LookMode } from '@f-light/core/look';
import { selectRealism, type Profile, type RaceGuide, type RealismPreset, type TouchMode, type VrPower } from '@f-light/core/profile';
import type { FlightSession } from '@f-light/core/session';
import { emptyOsdLayout, type Orientation, type OsdPlacement, type OsdSettings, type PlacedOsdItem } from '@f-light/core/settings';
import { windIn, type WindSetting } from '@f-light/core/wind';
import { setLanguage } from '../i18n';
import { buzz } from '../input/haptics';
import { chooseUsage } from '../platform/usageChoice';

export interface ProfileSettingsDeps {
  profile: Ref<Profile>;
  session: FlightSession;
  flying: Ref<boolean>;
  flown: Ref<string | undefined>;
  settingsOpen: Ref<boolean>;
  editingLayout: Ref<boolean>;
  selectedPad: () => Parameters<typeof buzz>[0];
  save: () => void;
}

export function useProfileSettings(deps: ProfileSettingsDeps) {
  function changeLanguage(lang: string | null) {
    deps.profile.value.language = lang;
    setLanguage(lang);
    deps.save();
  }
  function changeRaceGuide(guide: RaceGuide) {
    deps.profile.value.raceGuide = guide;
    deps.save();
  }
  function changeRaceGhost(on: boolean) {
    deps.profile.value.raceGhost = on;
    deps.save();
  }
  function changeRestartInPlace(on: boolean) {
    deps.profile.value.restartInPlace = deps.session.restartInPlace = on;
    deps.save();
  }
  function changeSoundVolume(volume: number) {
    deps.profile.value.soundVolume = volume;
    deps.save();
  }
  function changeVrPower(at: VrPower) {
    deps.profile.value.vrPower = at;
    deps.save();
  }
  function changeVibration(on: boolean) {
    deps.profile.value.vibration = on;
    deps.save();
    if (on) buzz(deps.selectedPad(), 'gate'); // a try, in the hand
  }
  function changeMouseFlight(on: boolean) {
    deps.profile.value.mouseFlight = on;
    deps.save();
  }
  function changeLessonStickHelp(on: boolean) {
    deps.profile.value.lessonStickHelp = on;
    deps.save();
  }
  function changeSkipControlsIntro(on: boolean) {
    deps.profile.value.skipControlsIntro = on; // from the next lesson started
    deps.save();
  }
  function changeRealBattery(on: boolean) {
    deps.profile.value.realBattery = on; // from the next flight or reset of the aircraft
    deps.save();
  }
  function changeWind(setting: WindSetting) {
    deps.profile.value.wind = setting;
    deps.session.wind = windIn(setting, deps.profile.value.flight.mode); // at once, mid-flight
    deps.save();
  }
  function changeColdStart(on: boolean) {
    deps.profile.value.coldStart = on; // from the next flight
    deps.save();
  }
  function changeRealism(preset: RealismPreset) {
    selectRealism(deps.profile.value, preset);
    deps.session.wind = windIn(deps.profile.value.wind, deps.profile.value.flight.mode);
    deps.save();
  }
  function changeLookMode(mode: LookMode) {
    deps.profile.value.lookMode = mode;
    deps.save();
  }
  function changeShowWelcome(on: boolean) {
    deps.profile.value.showWelcome = on;
    deps.save();
  }
  /** The switch in Settings, and the strip that asks (BottomStrip). */
  function changeTelemetry(on: boolean) {
    chooseUsage(on ? 'yes' : 'no');
    deps.profile.value.telemetry = on;
    deps.save();
  }
  function changeTouch(mode: TouchMode) {
    deps.profile.value.touch = mode;
    deps.save();
  }
  /** The pilot's stick mode: from Settings > Controls or the controller dialog. */
  function changeStickMode(mode: StickMode) {
    deps.profile.value.stickMode = mode;
    deps.save();
  }
  function changeKeys(keys: KeyBindings) {
    deps.profile.value.keys = keys;
    deps.save();
  }
  function changeKeyRates(rates: KeyRates) {
    deps.profile.value.keyRates = rates;
    deps.save();
  }
  function changeOsd(osd: OsdSettings) {
    deps.profile.value.osd = osd;
    deps.save();
  }

  const layoutPick = ref<AircraftCategory>();
  const osdAircraft = computed(() => {
    const base = (deps.flying.value && deps.flown.value) || deps.profile.value.flight.aircraft;
    const pick = deps.editingLayout.value && layoutPick.value;
    if (!pick || findAircraft(base)?.category === pick) return base;
    return AIRCRAFT.find((a) => a.category === pick && isFlyable(a))?.id ?? base;
  });
  const osdCategory = computed(() => findAircraft(osdAircraft.value)?.category ?? 'airplane');

  /** The shown kind's own layout, made when it has none yet. */
  function ownLayout() {
    const layouts = deps.profile.value.osd.layouts;
    return (layouts[osdCategory.value] ??= emptyOsdLayout());
  }

  function moveOsdItem(orientation: Orientation, item: PlacedOsdItem, placement: OsdPlacement | undefined) {
    const l = ownLayout();
    const { [item]: _, ...rest } = l.places[orientation];
    l.places[orientation] = placement ? { ...rest, [item]: placement } : rest;
    deps.save();
  }

  /** An element's size; back at 100 % it leaves the list, so it follows any later default. */
  function scaleOsdItem(item: PlacedOsdItem, scale: number) {
    const l = ownLayout();
    const { [item]: _, ...rest } = l.itemScale;
    l.itemScale = scale === 1 ? rest : { ...rest, [item]: scale };
    deps.save();
  }

  function resetOsdLayout(orientation: Orientation) {
    ownLayout().places[orientation] = {};
    deps.save();
  }

  /** The layouts as the editor opened, to leave without saving; and whether it asks. */
  let layoutBefore = '';
  const leavingLayout = ref(false);
  const layoutNow = () => JSON.stringify(deps.profile.value.osd.layouts);

  function editLayout() {
    deps.settingsOpen.value = false;
    layoutBefore = layoutNow();
    layoutPick.value = undefined;
    leavingLayout.value = false;
    deps.editingLayout.value = true;
  }

  function finishLayout() {
    deps.editingLayout.value = false;
    leavingLayout.value = false;
    deps.settingsOpen.value = true; // back where the player started
  }

  /** Exit (or Esc): leave without saving, asking first when something changed. */
  function exitLayout() {
    if (leavingLayout.value) leavingLayout.value = false; // Esc while asked: keep editing
    else if (layoutNow() !== layoutBefore) leavingLayout.value = true;
    else finishLayout();
  }

  function discardLayout() {
    deps.profile.value.osd.layouts = JSON.parse(layoutBefore) as OsdSettings['layouts'];
    deps.save();
    finishLayout();
  }

  return {
    changeLanguage,
    changeRaceGuide,
    changeRaceGhost,
    changeRestartInPlace,
    changeSoundVolume,
    changeVrPower,
    changeVibration,
    changeMouseFlight,
    changeLessonStickHelp,
    changeSkipControlsIntro,
    changeRealBattery,
    changeWind,
    changeColdStart,
    changeRealism,
    changeLookMode,
    changeShowWelcome,
    changeTelemetry,
    changeTouch,
    changeStickMode,
    changeKeys,
    changeKeyRates,
    changeOsd,
    layoutPick,
    osdAircraft,
    osdCategory,
    moveOsdItem,
    scaleOsdItem,
    resetOsdLayout,
    leavingLayout,
    editLayout,
    finishLayout,
    exitLayout,
    discardLayout,
  };
}
