<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  bindKey, defaultKeyRates, defaultKeys, KEY_GROUP_NAMES, KEY_GROUPS, KEY_STICK_RATES, KEY_THROTTLE_RATES,
  type KeyAction, type KeyBindings, type KeyRates,
} from '@f-light/core/keys';
import { STICK_MODES, type StickMode } from '@f-light/core/input';
import { calibrationModel, realismOf, RACE_GUIDES, VR_POWERS, type RaceGuide, type RealismPreset, type VrPower } from '@f-light/core/profile';
import { LOOK_MODES, type LookMode } from '@f-light/core/look';
import { WIND_SETTINGS, type WindSetting } from '@f-light/core/wind';
import {
  controllerFromText, readControllerFile,
  type ControllerProfile, type Profile, type TouchMode,
} from '@f-light/core/profile';
import {
  groundZoom, FLIGHT_DATA_FIELDS, FOV_RANGE, FOV_VIEWS, FPS_LIMITS, GRAPHICS_PRESETS, OSD_ITEMS, PLACED_OSD_ITEMS, RENDER_SCALES, SCENERY_DETAILS,
  ANTIALIASES, GOGGLES_VIEWS, SEASONS, SHADOW_DETAILS, STEADY_TREES, UNITS, VIDEO_QUALITIES, osdOpacity, presetOf, withPreset, type FlightDataField, type FovView,
  type GraphicsSettings, type OsdItem, type OsdSettings, type PlacedOsdItem, type RenderScale,
} from '@f-light/core/settings';
import { languages, signedDegrees, t } from '../i18n';
import { ACCOUNTS, type AccountUser } from '../platform/account';
import AccountPanel from './AccountPanel.vue';
import AppUpdatesCard from './AppUpdatesCard.vue';
import WebBuildCard from './WebBuildCard.vue';
import DownloadsCard from './DownloadsCard.vue';
import { UPDATES_URL } from '../platform/appUpdates';
import { SNAPSHOT } from '../platform/devFeatures';
import { prefersTouch } from '../platform/device';
import { keyLabel } from './keyHints';
import { savedControllerLabel } from './controllerName';
import { downloadController } from './controllerFile';
import { vWindow } from './windows';

export type SettingsTab = 'general' | 'controls' | 'graphics' | 'osd' | 'account';
const TABS: SettingsTab[] = ['general', 'controls', 'graphics', 'osd', ...(ACCOUNTS ? ['account' as const] : [])];
const TAB_ICONS: Record<SettingsTab, string> = {
  general: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6',
  controls: 'M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.2 2l-1.3-1.5h-5L8.2 15A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4zM8 10.5v3M6.5 12h3M16 11.5h.01M18 13.5h.01',
  graphics: 'M3 5h18v11H3zM8 20h8M12 16v4',
  osd: 'M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M9 12h6',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0',
};
const TOUCH_MODES: TouchMode[] = ['on', 'off'];

const props = defineProps<{
  profile: Profile;
  /** Usage reports go: not only the profile's switch, as a player may not have been asked yet (app/useUsageReports.ts). */
  usageOn: boolean;
  deviceId: string; // empty when no controller is connected
  deviceKey: string; // its model, as profile.controllers is keyed
  deviceName: string;
  /** Every connected controller, to pick the one set up here; and the picked one's index. */
  devices: { index: number; id: string; name: string; ready: boolean }[];
  deviceIndex?: number;
  showKeyboard: boolean; // a computer, where keys are shown and can be changed
  accountUser: AccountUser | null;
  /** The flight under way, whose map and race cannot be removed. */
  inUse?: { map?: string; track?: string };
}>();
const emit = defineEmits<{
  close: [];
  accountChange: [user: AccountUser | null];
  syncAccount: [];
  language: [lang: string | null];
  telemetry: [on: boolean];
  restartInPlace: [on: boolean];
  lookMode: [mode: LookMode];
  realBattery: [on: boolean];
  wind: [setting: WindSetting];
  realism: [preset: RealismPreset];
  coldStart: [on: boolean];
  skipControlsIntro: [on: boolean];
  lessonStickHelp: [on: boolean];
  vibration: [on: boolean];
  vrPower: [at: VrPower];
  mouseFlight: [on: boolean];
  raceGuide: [guide: RaceGuide];
  raceGhost: [on: boolean];
  showWelcome: [on: boolean];
  soundVolume: [volume: number];
  touch: [mode: TouchMode];
  calibrate: [];
  selectController: [index: number];
  useController: [controller: ControllerProfile]; // for the connected controller
  importController: [key: string, controller: ControllerProfile];
  deleteController: [key: string];
  graphics: [graphics: GraphicsSettings];
  osd: [osd: OsdSettings];
  editLayout: [];
  keys: [keys: KeyBindings];
  keyRates: [rates: KeyRates];
  stickMode: [mode: StickMode];
}>();

/** Kept by the caller, so the screen reopens on the tab the player left it on. */
const tab = defineModel<SettingsTab>('tab', { default: 'general' });

const value = (e: Event) => (e.target as HTMLSelectElement).value;

const setGraphics = (patch: Partial<GraphicsSettings>) => emit('graphics', { ...props.profile.graphics, ...patch });
const setFov = (view: FovView, degrees: number) =>
  setGraphics({ fov: { ...props.profile.graphics.fov, [view]: degrees } });
const scaleLabel = (s: RenderScale) => (s === 'auto' ? t.auto : t.graphics.percent(s * 100));

const setOsd = (patch: Partial<OsdSettings>) => emit('osd', { ...props.profile.osd, ...patch });
/** Background opacity: the one for all resets each element's own; an element's sets just it. */
const percentOf = (e: Event) => Number((e.target as HTMLInputElement).value) / 100;
const setOpacity = (e: Event) => setOsd({ opacity: percentOf(e), itemOpacity: {} });
const setItemOpacity = (item: PlacedOsdItem, e: Event) =>
  setOsd({ itemOpacity: { ...props.profile.osd.itemOpacity, [item]: percentOf(e) } });
/** A key rate from its slider (roll, pitch and yaw in percent). */
const STICK_RATES = ['roll', 'pitch', 'yaw'] as const;
const setKeyRate = (rate: keyof KeyRates, e: Event) => {
  const v = Number((e.target as HTMLInputElement).value);
  emit('keyRates', { ...props.profile.keyRates, [rate]: rate === 'throttle' ? v : v / 100 });
};
const showItem = (item: OsdItem, on: boolean) => setOsd({ show: { ...props.profile.osd.show, [item]: on } });
const showField = (field: FlightDataField, on: boolean) =>
  setOsd({ flightData: { ...props.profile.osd.flightData, [field]: on } });

// Changing a key: the next key pressed is taken, before the game sees it. Escape cancels.
const binding = ref<KeyAction | null>(null);
function takeKey(e: KeyboardEvent) {
  e.preventDefault();
  e.stopPropagation();
  if (e.repeat) return;
  if (e.code !== 'Escape') emit('keys', bindKey(props.profile.keys, binding.value!, e.code));
  binding.value = null;
}
watch(binding, (action) => {
  if (action) addEventListener('keydown', takeKey, true);
  else removeEventListener('keydown', takeKey, true);
});
onBeforeUnmount(() => removeEventListener('keydown', takeKey, true));

// Saved controllers: the connected one first, then the others by name.
const saved = computed(() => Object.entries(props.profile.controllers)
  .map(([key, c]) => ({ key, c, ...savedControllerLabel(key, c, key === props.deviceKey ? props.deviceName : undefined) }))
  .sort((a, b) => Number(b.key === props.deviceKey) - Number(a.key === props.deviceKey)
    || a.title.localeCompare(b.title)));
/** A deep, checked copy of a saved controller. */
const cloned = (c: ControllerProfile) => controllerFromText(JSON.stringify(c))!;
const exportController = downloadController;
function remove(key: string, name: string) {
  if (!confirm(t.confirmDeleteController(name))) return;
  emit('deleteController', key);
}
/** Reads a controller file into the saved list, under the model it was made with. */
const importMessage = ref('');
const importInput = ref<HTMLInputElement>();
async function importFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // the same file can be picked again
  if (!file) return;
  const imported = readControllerFile(await file.text().catch(() => ''), file.name);
  const key = imported && (imported.model && imported.model !== calibrationModel(props.deviceKey)
    ? imported.model : props.deviceKey);
  if (!imported || !key) {
    importMessage.value = imported ? t.importNeedsController : t.importInvalid;
    return;
  }
  const existing = props.profile.controllers[key];
  const label = savedControllerLabel(key, imported.controller).title;
  if (existing && !confirm(t.importReplace(savedControllerLabel(key, existing).title))) return;
  emit('importController', key, imported.controller);
  importMessage.value = t.imported(label);
}
</script>

<template>
  <div class="settings" role="dialog" v-window aria-labelledby="settings-title">
    <header class="hd">
      <h1 id="settings-title">{{ t.settings }}</h1>
      <button class="done" @click="emit('close')">{{ t.done }}</button>
    </header>

    <div class="body">
      <nav class="tabs" role="tablist" :aria-label="t.settings">
        <button v-for="id in TABS" :key="id" role="tab" :aria-selected="id === tab" @click="tab = id">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="TAB_ICONS[id]" /></svg>
          <span class="long">{{ t.settingsTabs[id] }}</span><span class="short">{{ t.settingsTabsShort[id] }}</span>
        </button>
      </nav>

      <main class="main" role="tabpanel">
        <div v-if="tab === 'general'" class="cols">
          <AppUpdatesCard v-if="UPDATES_URL" class="card" />
          <WebBuildCard v-else-if="SNAPSHOT" class="card" />
          <section class="card">
            <h2>{{ t.settingsSections.start }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.language }}</b></div>
              <select class="ctl" :value="profile.language ?? ''" :aria-label="t.language" @change="emit('language', value($event) || null)">
                <option value="">{{ t.auto }}</option>
                <option v-for="(name, code) in languages" :key="code" :value="code">{{ name }}</option>
              </select>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.showWelcome }}</b></div>
              <button class="sw" role="switch" :aria-checked="profile.showWelcome" :aria-label="t.showWelcome" @click="emit('showWelcome', !profile.showWelcome)"><i /></button>
            </div>
          </section>
          <section class="card">
            <h2>{{ t.settingsSections.sound }}</h2>
            <div class="row">
              <div class="rl sl"><b>{{ t.soundVolume }}</b></div>
              <div class="rng ctl wide">
                <input
                  type="range" min="0" max="100" step="5" :value="Math.round(profile.soundVolume * 100)" :aria-label="t.soundVolume"
                  @input="emit('soundVolume', percentOf($event))"
                >
                <output>{{ profile.soundVolume ? t.graphics.percent(Math.round(profile.soundVolume * 100)) : t.off }}</output>
              </div>
            </div>
            <p class="note">{{ t.soundNote }}</p>
          </section>
          <section class="card">
            <h2>{{ t.settingsSections.privacy }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.shareUsage }}</b><span class="hp">{{ t.shareUsageNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="usageOn" :aria-label="t.shareUsage" @click="emit('telemetry', !usageOn)"><i /></button>
            </div>
          </section>
          <DownloadsCard class="card" :in-use="inUse" />
          <section class="card">
            <h2>{{ t.settingsSections.flying }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.restartInPlace }}</b><span class="hp">{{ t.restartInPlaceNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="profile.restartInPlace" :aria-label="t.restartInPlace" @click="emit('restartInPlace', !profile.restartInPlace)"><i /></button>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.skipControlsIntro }}</b><span class="hp">{{ t.skipControlsIntroNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="profile.skipControlsIntro" :aria-label="t.skipControlsIntro" @click="emit('skipControlsIntro', !profile.skipControlsIntro)"><i /></button>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.lessonStickHelp }}</b><span class="hp">{{ t.lessonStickHelpNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="profile.lessonStickHelp" :aria-label="t.lessonStickHelp" @click="emit('lessonStickHelp', !profile.lessonStickHelp)"><i /></button>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.realism }}</b><span class="hp">{{ t.realismNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.realism">
                <button :aria-pressed="realismOf(profile) === 'relaxed'" @click="emit('realism', 'relaxed')">{{ t.relaxed }}</button>
                <button :aria-pressed="realismOf(profile) === 'realistic'" @click="emit('realism', 'realistic')">{{ t.realistic }}</button>
                <button v-if="realismOf(profile) === 'custom'" aria-pressed="true" disabled>{{ t.realismCustom }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.coldStart }}</b><span class="hp">{{ t.coldStartNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="profile.coldStart" :aria-label="t.coldStart" @click="emit('coldStart', !profile.coldStart)"><i /></button>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.realBattery }}</b><span class="hp">{{ t.realBatteryNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="profile.realBattery" :aria-label="t.realBattery" @click="emit('realBattery', !profile.realBattery)"><i /></button>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.wind }}</b><span class="hp">{{ t.windNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.wind">
                <button v-for="w in WIND_SETTINGS" :key="w" :aria-pressed="w === profile.wind" @click="emit('wind', w)">{{ t.winds[w] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.vibration }}</b><span class="hp">{{ t.vibrationNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="profile.vibration" :aria-label="t.vibration" @click="emit('vibration', !profile.vibration)"><i /></button>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.vrPower }}</b><span class="hp">{{ t.vrPowerNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.vrPower">
                <button v-for="p in VR_POWERS" :key="p" :aria-pressed="p === profile.vrPower" @click="emit('vrPower', p)">{{ t.vrPowers[p] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.mouseFlight }}</b><span class="hp">{{ t.mouseFlightNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="profile.mouseFlight" :aria-label="t.mouseFlight" @click="emit('mouseFlight', !profile.mouseFlight)"><i /></button>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.lookMode }}</b><span class="hp">{{ t.lookModeNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.lookMode">
                <button v-for="m in LOOK_MODES" :key="m" :aria-pressed="m === profile.lookMode" @click="emit('lookMode', m)">{{ t.lookModes[m] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.raceGuide }}</b><span class="hp">{{ t.raceGuideNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.raceGuide">
                <button v-for="g in RACE_GUIDES" :key="g" :aria-pressed="g === profile.raceGuide" @click="emit('raceGuide', g)">{{ t.raceGuides[g] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.raceGhost }}</b><span class="hp">{{ t.raceGhostNote }}</span></div>
              <button class="sw" role="switch" :aria-checked="profile.raceGhost" :aria-label="t.raceGhost" @click="emit('raceGhost', !profile.raceGhost)"><i /></button>
            </div>
            <p class="note">{{ t.aircraftDisclaimer }}</p>
          </section>
        </div>

        <div v-else-if="tab === 'controls'" class="cols">
          <section class="card">
            <h2>{{ t.pilot }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.stickMode }}</b><span class="hp">{{ t.stickModeNote }} {{ t.stickModes[profile.stickMode] }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.stickMode">
                <button v-for="m in STICK_MODES" :key="m" :aria-pressed="m === profile.stickMode" @click="emit('stickMode', m)">{{ t.stickModeShort(m) }}</button>
              </div>
            </div>
          </section>
          <section class="card">
            <h2>{{ t.controller }}</h2>
            <div v-if="devices.length > 1" class="row">
              <div class="rl"><b>{{ t.controllerPick }}</b><span class="hp">{{ t.controllersTogether }}</span></div>
              <select class="ctl" :value="deviceIndex" :aria-label="t.controllerPick" @change="emit('selectController', Number(value($event)))">
                <option v-for="d in devices" :key="d.index" :value="d.index">{{ d.ready ? d.name : t.controllerNotSetUp(d.name) }}</option>
              </select>
            </div>
            <div class="row text">
              <b>{{ deviceId ? deviceName : t.noController }}</b>
              <span v-if="deviceId" class="hp">{{ deviceId }}</span>
            </div>
            <div class="row">
              <div class="rl"><span v-if="deviceId" class="hp">{{ t.controllerNotListed }}</span></div>
              <button class="ctl" @click="emit('calibrate')">{{ t.controllerConfig }}</button>
            </div>
          </section>
          <section class="card">
            <h2>{{ t.savedControllers }}</h2>
            <p class="sd">{{ t.savedControllersNote }}</p>
            <p v-if="!saved.length" class="note">{{ t.noSavedControllers }}</p>
            <div v-for="{ key, c, title, detail } in saved" :key="key" class="item">
              <div class="rl">
                <b>{{ title }}</b>
                <span class="hp">{{ detail }}{{ key === deviceKey ? ` · ${t.connectedNow}` : '' }}{{ c.mapping ? '' : ` · ${t.uncalibrated}` }}</span>
              </div>
              <div class="btns">
                <button v-if="key !== deviceKey" :disabled="!deviceKey || !c.mapping" @click="emit('useController', cloned(c))">{{ t.useForThis }}</button>
                <button @click="exportController(calibrationModel(key), c, title)">{{ t.exportController }}</button>
                <button class="danger" @click="remove(key, title)">{{ t.deleteController }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.settingsSections.controllerFiles }}</b><span class="hp">{{ t.controllerFilesNote }}</span></div>
              <button class="ctl" @click="importInput?.click()">{{ t.importController }}</button>
            </div>
            <input ref="importInput" type="file" accept=".json,application/json" :aria-label="t.importController" hidden @change="importFile">
            <p v-if="importMessage" class="note" role="status">{{ importMessage }}</p>
          </section>
          <section class="card">
            <h2>{{ t.onScreenSticks }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.onScreenSticks }}</b><span class="hp">{{ t.onScreenSticksNote }}</span></div>
              <div class="seg ctl" role="group" :aria-label="t.onScreenSticks">
                <button v-for="m in TOUCH_MODES" :key="m" :aria-pressed="m === profile.touch" @click="emit('touch', m)">{{ t[m] }}</button>
              </div>
            </div>
          </section>
          <template v-if="showKeyboard">
            <section class="card">
              <h2>{{ t.keyboard }}</h2>
              <p class="sd">{{ t.keyboardNote }}</p>
              <!-- Grouped as in the controller setup (core KEY_GROUPS). -->
              <template v-for="group in KEY_GROUP_NAMES" :key="group">
                <h3 class="kg">{{ group === 'sticks' ? t.keySticks : t.setupScreen.groups[group] }}</h3>
                <div class="keys">
                  <div v-for="action in KEY_GROUPS[group]" :key="action" class="key">
                    <span>{{ t.keyActions[action] }}</span>
                    <button :aria-pressed="binding === action" @click="binding = binding === action ? null : action">
                      {{ binding === action ? t.pressKey : profile.keys[action] ? keyLabel(profile.keys[action]) : t.noKey }}
                    </button>
                  </div>
                  <!-- Escape always opens the menu: it cannot be changed. -->
                  <div v-if="group === 'simulator'" class="key"><span>{{ t.inGame.menu }}</span><kbd>{{ keyLabel('Escape') }}</kbd></div>
                </div>
              </template>
              <div class="row"><span /><button class="ctl" @click="binding = null; emit('keys', defaultKeys())">{{ t.defaultKeys }}</button></div>
            </section>
            <section class="card">
              <h2>{{ t.keyRates }}</h2>
              <p class="sd">{{ t.keyRatesNote }}</p>
              <div v-for="rate in STICK_RATES" :key="rate" class="row">
                <div class="rl sl"><b>{{ t.keyRateNames[rate] }}</b></div>
                <div class="rng ctl wide">
                  <input
                    type="range" :min="KEY_STICK_RATES.min * 100" :max="KEY_STICK_RATES.max * 100" step="5"
                    :value="Math.round(profile.keyRates[rate] * 100)" :aria-label="t.keyRateNames[rate]" @input="setKeyRate(rate, $event)"
                  >
                  <output>{{ t.graphics.percent(Math.round(profile.keyRates[rate] * 100)) }}</output>
                </div>
              </div>
              <div class="row">
                <div class="rl sl"><b>{{ t.keyRateNames.throttle }}</b></div>
                <div class="rng ctl wide">
                  <input
                    type="range" :min="KEY_THROTTLE_RATES.min" :max="KEY_THROTTLE_RATES.max" step="0.25"
                    :value="profile.keyRates.throttle" :aria-label="t.keyRateNames.throttle" @input="setKeyRate('throttle', $event)"
                  >
                  <output>{{ t.keyThrottleTime((1 / profile.keyRates.throttle).toFixed(1)) }}</output>
                </div>
              </div>
              <div class="row">
                <div class="rl"><b>{{ t.springThrottle }}</b><span class="hp">{{ t.springThrottleNote }}</span></div>
                <button
                  class="sw" role="switch" :aria-checked="!!profile.keyRates.springThrottle" :aria-label="t.springThrottle"
                  @click="emit('keyRates', { ...profile.keyRates, springThrottle: !profile.keyRates.springThrottle })"
                ><i /></button>
              </div>
              <div class="row"><span /><button class="ctl" @click="emit('keyRates', defaultKeyRates())">{{ t.defaultKeyRates }}</button></div>
            </section>
          </template>
        </div>

        <div v-else-if="tab === 'graphics'" class="cols">
          <section class="card">
            <h2>{{ t.graphics.quality }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.quality }}</b><span class="hp">{{ profile.graphics.autoPreset ? t.graphics.qualityAuto : t.graphics.qualityNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.quality">
                <button v-for="p in GRAPHICS_PRESETS" :key="p" :aria-pressed="presetOf(profile.graphics) === p" @click="emit('graphics', withPreset(profile.graphics, p, false, prefersTouch()))">{{ t.graphics.presets[p] }}</button>
                <button v-if="presetOf(profile.graphics) === 'custom'" aria-pressed="true" disabled>{{ t.graphics.presets.custom }}</button>
              </div>
            </div>
          </section>
          <section class="card">
            <h2>{{ t.settingsSections.performance }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.resolution }}</b><span class="hp">{{ t.graphics.resolutionNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.resolution">
                <button v-for="s in RENDER_SCALES" :key="s" :aria-pressed="profile.graphics.renderScale === s" @click="setGraphics({ renderScale: s })">{{ scaleLabel(s) }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.fpsLimit }}</b><span class="hp">{{ t.graphics.fpsNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.fpsLimit">
                <button v-for="f in FPS_LIMITS" :key="f" :aria-pressed="profile.graphics.fpsLimit === f" @click="setGraphics({ fpsLimit: f })">{{ f ? t.graphics.fps(f) : t.graphics.noLimit }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.antialias }}</b><span class="hp">{{ t.graphics.antialiasNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.antialias">
                <button v-for="a in ANTIALIASES" :key="a" :aria-pressed="profile.graphics.antialias === a" @click="setGraphics({ antialias: a })">{{ t.graphics.antialiases[a] }}</button>
              </div>
            </div>
          </section>
          <section class="card">
            <h2>{{ t.settingsSections.scene }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.radioVideo }}</b><span class="hp">{{ t.graphics.radioVideoNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.radioVideo">
                <button v-for="v in VIDEO_QUALITIES" :key="v" :aria-pressed="profile.graphics.radioVideo === v" @click="setGraphics({ radioVideo: v })">{{ t.graphics.presets[v] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.scenery }}</b><span class="hp">{{ t.graphics.sceneryNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.scenery">
                <button v-for="v in SCENERY_DETAILS" :key="v" :aria-pressed="profile.graphics.scenery === v" @click="setGraphics({ scenery: v })">{{ t.graphics.presets[v] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.shadows }}</b><span class="hp">{{ t.graphics.shadowsNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.shadows">
                <button v-for="v in SHADOW_DETAILS" :key="v" :aria-pressed="profile.graphics.shadows === v" @click="setGraphics({ shadows: v })">{{ t.graphics.shadowLevels[v] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.steadyTrees }}</b><span class="hp">{{ t.graphics.steadyTreesNote }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.steadyTrees">
                <button v-for="v in STEADY_TREES" :key="v" :aria-pressed="profile.graphics.steadyTrees === v" @click="setGraphics({ steadyTrees: v })">{{ t.graphics.steadyTreesWhen[v] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.season }}</b></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.season">
                <button v-for="v in SEASONS" :key="v" :aria-pressed="profile.graphics.season === v" @click="setGraphics({ season: v })">{{ t.graphics.seasons[v] }}</button>
              </div>
            </div>
            <div class="row">
              <div class="rl"><b>{{ t.graphics.goggles }}</b><span class="hp">{{ t.graphics.gogglesNote }}</span>
                <span v-if="profile.graphics.goggles !== 'off' && !deviceId && !showKeyboard" class="hp warn" role="status">{{ t.goggles.needs.controller }}</span></div>
              <div class="seg ctl wide" role="group" :aria-label="t.graphics.goggles">
                <button v-for="v in GOGGLES_VIEWS" :key="v" :aria-pressed="profile.graphics.goggles === v" @click="setGraphics({ goggles: v })">{{ t.graphics.gogglesViews[v] }}</button>
              </div>
            </div>
          </section>
          <section class="card">
            <h2>{{ t.graphics.fov }}</h2>
            <div v-for="v in FOV_VIEWS" :key="v" class="row">
              <div class="rl sl"><b>{{ t.views[v] }}</b></div>
              <div class="rng ctl wide">
                <input
                  type="range" :min="-FOV_RANGE" :max="FOV_RANGE" step="1" :value="profile.graphics.fov[v]" :aria-label="t.views[v]"
                  @input="setFov(v, Number(($event.target as HTMLInputElement).value))"
                >
                <output>{{ v === 'ground' ? t.graphics.percent(Math.round(100 / groundZoom(profile.graphics.fov[v]))) : signedDegrees(profile.graphics.fov[v]) }}</output>
              </div>
            </div>
            <p class="note">{{ t.graphics.fovNote }}</p>
          </section>
        </div>

        <div v-else-if="tab === 'osd'" class="cols">
          <section class="card">
            <h2>{{ t.osd.elements }}</h2>
            <template v-for="item in OSD_ITEMS" :key="item">
              <div class="row">
                <div class="rl">
                  <b>{{ t.osd.items[item] }}</b>
                  <span v-if="item === 'radioScreen'" class="hp">{{ t.osd.radioScreenNote }}</span>
                  <span v-if="item === 'homeArrow'" class="hp">{{ t.osd.homeArrowNote }}</span>
                  <span v-if="item === 'race'" class="hp">{{ t.osd.raceNote }}</span>
                  <span v-if="item === 'attitude'" class="hp">{{ t.osd.attitudeNote }}</span>
                  <span v-if="item === 'controls'" class="hp">{{ t.osd.controlsNote }}</span>
                  <span v-if="item === 'droneOsd'" class="hp">{{ t.osd.droneOsdNote }}</span>
                </div>
                <button class="sw" role="switch" :aria-checked="profile.osd.show[item]" :aria-label="t.osd.items[item]" @click="showItem(item, !profile.osd.show[item])"><i /></button>
              </div>
              <div v-if="item === 'flightData'" class="row chips" :class="{ off: !profile.osd.show.flightData }">
                <button
                  v-for="f in FLIGHT_DATA_FIELDS" :key="f" role="checkbox" :aria-checked="profile.osd.flightData[f]"
                  :disabled="!profile.osd.show.flightData" @click="showField(f, !profile.osd.flightData[f])"
                >{{ profile.osd.flightData[f] ? '✓ ' : '' }}{{ t.osd.fields[f] }}</button>
              </div>
            </template>
          </section>
          <section class="card">
            <h2>{{ t.osd.background }}</h2>
            <p class="sd">{{ t.osd.backgroundNote }}</p>
            <div class="row">
              <div class="rl sl"><b>{{ t.osd.allElements }}</b></div>
              <div class="rng ctl wide">
                <input type="range" min="0" max="100" step="5" :value="Math.round(profile.osd.opacity * 100)" :aria-label="t.osd.allElements" @input="setOpacity">
                <output>{{ t.graphics.percent(Math.round(profile.osd.opacity * 100)) }}</output>
              </div>
            </div>
            <template v-for="item in PLACED_OSD_ITEMS" :key="item">
              <div v-if="profile.osd.show[item]" class="row">
                <div class="rl sl"><b>{{ t.osd.items[item] }}</b></div>
                <div class="rng ctl wide">
                  <input
                    type="range" min="0" max="100" step="5" :value="Math.round(osdOpacity(profile.osd, item) * 100)"
                    :aria-label="t.osd.items[item]" @input="setItemOpacity(item, $event)"
                  >
                  <output>{{ t.graphics.percent(Math.round(osdOpacity(profile.osd, item) * 100)) }}</output>
                </div>
              </div>
            </template>
          </section>
          <section class="card">
            <h2>{{ t.osd.units }}</h2>
            <div class="row">
              <div class="seg wide" role="group" :aria-label="t.osd.units">
                <button v-for="u in UNITS" :key="u" :aria-pressed="profile.osd.units === u" @click="setOsd({ units: u })">{{ t.osd.unitNames[u] }}</button>
              </div>
            </div>
          </section>
          <section class="card">
            <h2>{{ t.osd.layout }}</h2>
            <div class="row">
              <div class="rl"><b>{{ t.osd.editLayout }}</b><span class="hp">{{ t.osd.layoutNote }}</span></div>
              <button class="ctl" @click="emit('editLayout')">{{ t.osd.editLayout }}</button>
            </div>
          </section>
        </div>

        <AccountPanel
          v-else-if="tab === 'account'"
          :user="accountUser"
          @change="emit('accountChange', $event)"
          @opt-out="emit('telemetry', false)"
          @sync="emit('syncAccount')"
        />
      </main>
    </div>
  </div>
</template>

<style scoped>
/* docs/design/source/Settings.dc.html */
.settings {
  position: fixed; inset: 0; z-index: 8; container: st / size; display: flex; flex-direction: column; overflow: hidden;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  background: #0d141c; color: #eef3f7; font: 15px/1.4 Barlow, system-ui, sans-serif;
}
button, select {
  font: inherit; color: inherit; cursor: pointer; border: 1px solid #2c3d4e; background: #17222e;
  border-radius: 10px; min-height: 44px; min-width: 0; padding: 0 14px;
}
button:disabled { cursor: not-allowed; opacity: 0.45; }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
select { font-weight: 600; min-width: 150px; max-width: 100%; }
.hd { display: flex; align-items: center; gap: 12px; min-height: 60px; padding: 8px 16px; box-sizing: border-box; border-bottom: 1px solid #223140; }
.hd h1 { flex: 1; margin: 0; font: 700 28px 'Barlow Condensed', Barlow, sans-serif; }
.done { padding: 0 26px; background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; font-weight: 700; }
.body { flex: 1; min-height: 0; display: grid; grid-template-columns: 230px minmax(0, 1fr); }
.tabs { display: flex; flex-direction: column; gap: 6px; padding: 14px 12px; border-right: 1px solid #223140; overflow: auto; }
.tabs button {
  display: flex; align-items: center; gap: 12px; min-height: 48px; text-align: left; font-weight: 600;
  border-color: transparent; background: transparent;
}
.tabs [aria-selected='true'] { background: #1b2c3d; border-color: #ff8a3d; }
.tabs svg { width: 22px; height: 22px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.tabs .short { display: none; }
.main { min-height: 0; overflow: auto; padding: 16px; box-sizing: border-box; }
.cols { columns: 2; column-gap: 16px; max-width: 1200px; margin-inline: auto; }
.card { break-inside: avoid; margin: 0 0 16px; padding: 6px 16px 8px; border-radius: 14px; border: 1px solid #223140; background: #111b25; }
.card h2 { margin: 10px 0 2px; font: 700 19px 'Barlow Condensed', Barlow, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; color: #6fd0ff; }
.sd { margin: 0 0 4px; font-size: 13px; line-height: 1.35; color: #a9bac9; }
.row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px; padding: 10px 0; border-top: 1px solid #1d2b39; }
.card h2 + .row, .sd + .row { border-top: none; }
.row.text { display: block; }
.row.text b { display: block; font-weight: 600; }
.rl { flex: 1 1 220px; min-width: 0; }
.rl b { display: block; font-weight: 600; }
.rl.sl { flex: 0 1 130px; }
.hp { display: block; margin-top: 2px; font-size: 13px; line-height: 1.35; color: #a9bac9; overflow-wrap: anywhere; }
.hp.warn { color: #ffc861; }
.ctl { flex: 0 0 auto; max-width: 100%; }
.wide { flex: 1 1 260px; }
.seg { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.seg button { min-height: 40px; padding: 0 14px; font-weight: 600; }
.seg [aria-pressed='true'], .chips [aria-checked='true'] { background: #eef3f7; border-color: #eef3f7; color: #0d141c; }
.seg [aria-pressed='true']:disabled { opacity: 0.7; }
.sw { position: relative; width: 52px; height: 30px; min-height: 30px; padding: 0; border-radius: 99px; background: #243444; flex: none; }
.sw i { position: absolute; top: 3px; left: 4px; width: 22px; height: 22px; border-radius: 50%; background: #eef3f7; transition: left 0.15s; }
.sw[aria-checked='true'] { background: #ff8a3d; border-color: #ff8a3d; }
.sw[aria-checked='true'] i { left: 26px; }
.rng { display: flex; align-items: center; gap: 12px; }
.rng input { flex: 1; min-width: 0; height: 30px; accent-color: #ff8a3d; }
.rng output { min-width: 44px; text-align: right; font-variant-numeric: tabular-nums; color: #c3d0db; }
.chips { justify-content: flex-start; gap: 6px; }
.chips button { min-height: 36px; padding: 0 12px; font-weight: 600; }
.chips.off { opacity: 0.45; }
.kg { margin: 10px 0 0; font-size: 14px; color: #a9bac9; }
.keys { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; width: 100%; padding: 6px 0; }
.key { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 44px; }
.key button, .key kbd { min-width: 54px; font: 600 15px ui-monospace, monospace; text-align: center; }
.key kbd { margin: 0; padding: 0 14px; line-height: 42px; border: 1px solid #2c3d4e; border-radius: 10px; opacity: 0.7; box-sizing: border-box; }
.key [aria-pressed='true'] { border-color: #6fd0ff; background: #6fd0ff22; font: 400 13px Barlow, sans-serif; }
.item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 8px 0; border-top: 1px solid #1d2b39; }
.sd + .item { border-top: none; }
.item .rl { flex: 1 1 160px; }
.btns { display: flex; flex-wrap: wrap; gap: 8px; }
.btns button { min-height: 40px; font-weight: 600; }
.danger { color: #ffb0b0; border-color: #6b3a3a; }
.note { margin: 6px 0 4px; font-size: 12px; line-height: 1.4; color: #8ea2b4; }

/* Narrower: tabs as an icon row on top (upright) or a rail at the left (sideways), one column. */
@container st (max-width: 899px) {
  .body { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .tabs { flex-direction: row; padding: 8px 10px; border-right: none; border-bottom: 1px solid #223140; }
  .tabs button { flex: 1 1 0; flex-direction: column; justify-content: center; gap: 2px; min-height: 52px; padding: 4px; text-align: center; font-size: 13px; }
  .tabs .long { display: none; }
  .tabs .short { display: inline; }
  .cols { columns: 1; }
  .main { padding: 12px; }
}
@container st (max-width: 899px) and (orientation: landscape) {
  .body { grid-template-columns: 96px minmax(0, 1fr); grid-template-rows: none; }
  .tabs { flex-direction: column; padding: 6px; border-bottom: none; border-right: 1px solid #223140; }
  .tabs button { flex: none; min-height: 46px; }
}
@container st ((orientation: portrait) and (max-width: 420px)) or ((orientation: landscape) and (max-height: 500px)) {
  .settings { font-size: 14px; }
  .hd { min-height: 48px; padding: 4px 10px; }
  .hd h1 { font-size: 24px; }
  .hd button { min-height: 38px; }
  .main { padding: 8px; }
  .card { padding: 4px 12px 6px; margin-bottom: 10px; }
  .card h2 { font-size: 17px; }
  .row { padding: 8px 0; }
  .hp { font-size: 12px; }
  .seg button { min-height: 36px; padding: 0 11px; }
  .keys { column-gap: 14px; }
  .tabs button { min-height: 44px; }
}
@container st (orientation: landscape) and (max-height: 340px) {
  .hd { min-height: 40px; }
  .hd h1 { font-size: 22px; }
  .hd button { min-height: 32px; }
  .tabs button { min-height: 36px; font-size: 12px; }
  .tabs svg { width: 18px; height: 18px; }
  .body { grid-template-columns: 80px minmax(0, 1fr); }
}
@container st (max-width: 420px) {
  .keys { grid-template-columns: 1fr; }
  select { min-width: 0; }
}
</style>
