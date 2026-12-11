<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  bindKey, defaultKeyRates, defaultKeys, KEY_ACTIONS, KEY_STICK_RATES, KEY_THROTTLE_RATES,
  type KeyAction, type KeyBindings, type KeyRates,
} from '@f-light/core/keys';
import { STICK_MODES, type StickMode } from '@f-light/core/input';
import {
  controllerFromText, readControllerFile,
  type ControllerProfile, type Profile, type TouchMode,
} from '@f-light/core/profile';
import {
  FLIGHT_DATA_FIELDS, FOV_RANGE, FOV_VIEWS, FPS_LIMITS, GRAPHICS_PRESETS, OSD_ITEMS, PLACED_OSD_ITEMS, RENDER_SCALES, SCENERY_DETAILS,
  SEASONS, SHADOW_DETAILS, UNITS, VIDEO_QUALITIES, osdOpacity, presetOf, withPreset, type FlightDataField, type FovView, type GraphicsPreset,
  type GraphicsSettings, type OsdItem, type OsdSettings, type PlacedOsdItem, type RenderScale, type SceneryDetail, type Season, type ShadowDetail, type Units,
  type VideoQuality,
} from '@f-light/core/settings';
import { languages, signedDegrees, t } from '../i18n';
import { keyLabel } from './keyHints';
import { savedControllerLabel } from './controllerName';
import { downloadController } from './controllerFile';

export type SettingsTab = 'general' | 'controls' | 'graphics' | 'osd';
const TABS: SettingsTab[] = ['general', 'controls', 'graphics', 'osd'];

const props = defineProps<{
  profile: Profile;
  deviceId: string; // empty when no controller is connected
  deviceKey: string; // its model, as profile.controllers is keyed
  deviceName: string;
  /** Every connected controller, to pick the one set up here; and the picked one's index. */
  devices: { index: number; id: string; name: string; ready: boolean }[];
  deviceIndex?: number;
  showKeyboard: boolean; // a computer, where keys are shown and can be changed
}>();
const emit = defineEmits<{
  close: [];
  language: [lang: string | null];
  telemetry: [on: boolean];
  restartInPlace: [on: boolean];
  showWelcome: [on: boolean];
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
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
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
  const imported = readControllerFile(await file.text(), file.name);
  const key = imported && (imported.model || props.deviceKey);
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
  <div class="settings" role="dialog" aria-modal="true" :aria-label="t.settings">
    <div class="sheet">
      <header>
        <h1>{{ t.settings }}</h1>
        <button class="close" :aria-label="t.close" @click="emit('close')">✕</button>
      </header>

      <div class="tabs" role="tablist">
        <button
          v-for="id in TABS" :key="id" role="tab" :aria-selected="id === tab" @click="tab = id"
        >{{ t.settingsTabs[id] }}</button>
      </div>

      <section v-if="tab === 'general'" role="tabpanel">
        <label>{{ t.language }}
          <select :value="profile.language ?? ''" @change="emit('language', value($event) || null)">
            <option value="">{{ t.auto }}</option>
            <option v-for="(name, code) in languages" :key="code" :value="code">{{ name }}</option>
          </select>
        </label>
        <label class="check">
          <input
            type="checkbox" :checked="profile.telemetry"
            @change="emit('telemetry', ($event.target as HTMLInputElement).checked)"
          >
          {{ t.shareUsage }}
        </label>
        <p class="note">{{ t.shareUsageNote }}</p>
        <label class="check">
          <input
            type="checkbox" :checked="profile.restartInPlace"
            @change="emit('restartInPlace', ($event.target as HTMLInputElement).checked)"
          >
          {{ t.restartInPlace }}
        </label>
        <p class="note">{{ t.restartInPlaceNote }}</p>
        <label class="check">
          <input
            type="checkbox" :checked="profile.showWelcome"
            @change="emit('showWelcome', ($event.target as HTMLInputElement).checked)"
          >
          {{ t.showWelcome }}
        </label>
        <p class="note">{{ t.aircraftDisclaimer }}</p>
      </section>

      <section v-else-if="tab === 'controls'" role="tabpanel">
        <h2>{{ t.pilot }}</h2>
        <label>{{ t.stickMode }}
          <select :value="profile.stickMode" @change="emit('stickMode', Number(value($event)) as StickMode)">
            <option v-for="m in STICK_MODES" :key="m" :value="m">{{ t.stickModes[m] }}</option>
          </select>
        </label>
        <p class="note">{{ t.stickModeNote }}</p>

        <h2>{{ t.controller }}</h2>
        <template v-if="devices.length > 1">
          <label>{{ t.controllerPick }}
            <select :value="deviceIndex" @change="emit('selectController', Number(value($event)))">
              <option v-for="d in devices" :key="d.index" :value="d.index">{{ d.ready ? d.name : t.controllerNotSetUp(d.name) }}</option>
            </select>
          </label>
          <p class="note">{{ t.controllersTogether }}</p>
        </template>
        <div v-if="deviceId">{{ deviceName }}<div class="note">{{ deviceId }}</div></div>
        <div v-else>{{ t.noController }}</div>
        <p v-if="deviceId" class="note">{{ t.controllerNotListed }}</p>
        <button class="action" @click="emit('calibrate')">{{ t.controllerConfig }}</button>

        <h2>{{ t.savedControllers }}</h2>
        <p class="note">{{ t.savedControllersNote }}</p>
        <p v-if="!saved.length" class="note">{{ t.noSavedControllers }}</p>
        <div v-for="{ key, c, title, detail } in saved" :key="key" class="saved">
          <div class="saved-row">
            <span>
              {{ title }}
              <span class="note">
                {{ detail }}{{ key === deviceKey ? ` · ${t.connectedNow}` : '' }}{{
                  c.mapping ? '' : ` · ${t.uncalibrated}` }}
              </span>
            </span>
            <span class="saved-actions">
              <button
                v-if="key !== deviceKey" :disabled="!deviceKey || !c.mapping"
                @click="emit('useController', cloned(c))"
              >{{ t.useForThis }}</button>
              <button @click="exportController(key, c, title)">{{ t.exportController }}</button>
              <button @click="remove(key, title)">{{ t.deleteController }}</button>
            </span>
          </div>
        </div>
        <button class="action" @click="importInput?.click()">{{ t.importController }}</button>
        <input ref="importInput" type="file" accept=".json,application/json" :aria-label="t.importController" hidden @change="importFile">
        <p v-if="importMessage" class="note" role="status">{{ importMessage }}</p>

        <h2>{{ t.onScreenSticks }}</h2>
        <select :value="profile.touch" :aria-label="t.onScreenSticks" @change="emit('touch', value($event) as TouchMode)">
          <option value="on">{{ t.on }}</option>
          <option value="off">{{ t.off }}</option>
        </select>
        <p class="note">{{ t.onScreenSticksNote }}</p>

        <template v-if="showKeyboard">
          <h2>{{ t.keyboard }}</h2>
          <p class="note">{{ t.keyboardNote }}</p>
          <div class="keys">
            <div v-for="action in KEY_ACTIONS" :key="action">
              <span>{{ t.keyActions[action] }}</span>
              <button :aria-pressed="binding === action" @click="binding = binding === action ? null : action">
                {{ binding === action ? t.pressKey : keyLabel(profile.keys[action]) }}
              </button>
            </div>
          </div>
          <button class="action" @click="binding = null; emit('keys', defaultKeys())">{{ t.defaultKeys }}</button>

          <h2>{{ t.keyRates }}</h2>
          <label v-for="rate in STICK_RATES" :key="rate" class="slider">
            <span>{{ t.keyRateNames[rate] }}</span>
            <input
              type="range" :min="KEY_STICK_RATES.min * 100" :max="KEY_STICK_RATES.max * 100" step="5"
              :value="Math.round(profile.keyRates[rate] * 100)" @input="setKeyRate(rate, $event)"
            >
            <output>{{ t.graphics.percent(Math.round(profile.keyRates[rate] * 100)) }}</output>
          </label>
          <label class="slider">
            <span>{{ t.keyRateNames.throttle }}</span>
            <input
              type="range" :min="KEY_THROTTLE_RATES.min" :max="KEY_THROTTLE_RATES.max" step="0.25"
              :value="profile.keyRates.throttle" @input="setKeyRate('throttle', $event)"
            >
            <output>{{ t.keyThrottleTime((1 / profile.keyRates.throttle).toFixed(1)) }}</output>
          </label>
          <p class="note">{{ t.keyRatesNote }}</p>
          <button class="action" @click="emit('keyRates', defaultKeyRates())">{{ t.defaultKeyRates }}</button>
        </template>
      </section>

      <section v-else-if="tab === 'graphics'" role="tabpanel">
        <h2>{{ t.graphics.quality }}</h2>
        <select
          :value="presetOf(profile.graphics)" :aria-label="t.graphics.quality"
          @change="emit('graphics', withPreset(profile.graphics, value($event) as GraphicsPreset, false))"
        >
          <option v-for="p in GRAPHICS_PRESETS" :key="p" :value="p">{{ t.graphics.presets[p] }}</option>
          <option v-if="presetOf(profile.graphics) === 'custom'" value="custom" disabled>{{ t.graphics.presets.custom }}</option>
        </select>
        <p class="note">{{ profile.graphics.autoPreset ? t.graphics.qualityAuto : t.graphics.qualityNote }}</p>

        <h2>{{ t.graphics.resolution }}</h2>
        <select
          :value="String(profile.graphics.renderScale)" :aria-label="t.graphics.resolution"
          @change="setGraphics({ renderScale: RENDER_SCALES.find((s) => String(s) === value($event))! })"
        >
          <option v-for="s in RENDER_SCALES" :key="s" :value="String(s)">{{ scaleLabel(s) }}</option>
        </select>
        <p class="note">{{ t.graphics.resolutionNote }}</p>

        <h2>{{ t.graphics.fpsLimit }}</h2>
        <select
          :value="profile.graphics.fpsLimit" :aria-label="t.graphics.fpsLimit"
          @change="setGraphics({ fpsLimit: Number(value($event)) as GraphicsSettings['fpsLimit'] })"
        >
          <option v-for="f in FPS_LIMITS" :key="f" :value="f">{{ f ? t.graphics.fps(f) : t.graphics.noLimit }}</option>
        </select>
        <p class="note">{{ t.graphics.fpsNote }}</p>

        <label class="check">
          <input
            type="checkbox" :checked="profile.graphics.antialias"
            @change="setGraphics({ antialias: ($event.target as HTMLInputElement).checked })"
          >
          {{ t.graphics.antialias }}
        </label>
        <p class="note">{{ t.graphics.antialiasNote }}</p>

        <h2>{{ t.graphics.radioVideo }}</h2>
        <select
          :value="profile.graphics.radioVideo" :aria-label="t.graphics.radioVideo"
          @change="setGraphics({ radioVideo: value($event) as VideoQuality })"
        >
          <option v-for="v in VIDEO_QUALITIES" :key="v" :value="v">{{ t.graphics.presets[v] }}</option>
        </select>
        <p class="note">{{ t.graphics.radioVideoNote }}</p>

        <h2>{{ t.graphics.scenery }}</h2>
        <select
          :value="profile.graphics.scenery" :aria-label="t.graphics.scenery"
          @change="setGraphics({ scenery: value($event) as SceneryDetail })"
        >
          <option v-for="v in SCENERY_DETAILS" :key="v" :value="v">{{ t.graphics.presets[v] }}</option>
        </select>
        <p class="note">{{ t.graphics.sceneryNote }}</p>

        <h2>{{ t.graphics.shadows }}</h2>
        <select
          :value="profile.graphics.shadows" :aria-label="t.graphics.shadows"
          @change="setGraphics({ shadows: value($event) as ShadowDetail })"
        >
          <option v-for="v in SHADOW_DETAILS" :key="v" :value="v">{{ t.graphics.shadowLevels[v] }}</option>
        </select>
        <p class="note">{{ t.graphics.shadowsNote }}</p>

        <h2>{{ t.graphics.season }}</h2>
        <select
          :value="profile.graphics.season" :aria-label="t.graphics.season"
          @change="setGraphics({ season: value($event) as Season })"
        >
          <option v-for="v in SEASONS" :key="v" :value="v">{{ t.graphics.seasons[v] }}</option>
        </select>

        <h2>{{ t.graphics.fov }}</h2>
        <label v-for="v in FOV_VIEWS" :key="v" class="slider">
          <span>{{ t.views[v] }}</span>
          <input
            type="range" :min="-FOV_RANGE" :max="FOV_RANGE" step="1" :value="profile.graphics.fov[v]"
            @input="setFov(v, Number(($event.target as HTMLInputElement).value))"
          >
          <output>{{ signedDegrees(profile.graphics.fov[v]) }}</output>
        </label>
        <p class="note">{{ t.graphics.fovNote }}</p>
      </section>

      <section v-else role="tabpanel">
        <h2>{{ t.osd.elements }}</h2>
        <template v-for="item in OSD_ITEMS" :key="item">
          <label class="check">
            <input type="checkbox" :checked="profile.osd.show[item]" @change="showItem(item, checked($event))">
            {{ t.osd.items[item] }}
          </label>
          <p v-if="item === 'radioScreen'" class="note sub">{{ t.osd.radioScreenNote }}</p>
          <p v-if="item === 'homeArrow'" class="note sub">{{ t.osd.homeArrowNote }}</p>
          <div v-if="item === 'flightData' && profile.osd.show.flightData" class="sub">
            <label v-for="f in FLIGHT_DATA_FIELDS" :key="f" class="check">
              <input type="checkbox" :checked="profile.osd.flightData[f]" @change="showField(f, checked($event))">
              {{ t.osd.fields[f] }}
            </label>
          </div>
        </template>

        <h2>{{ t.osd.background }}</h2>
        <label class="slider">
          <span>{{ t.osd.allElements }}</span>
          <input type="range" min="0" max="100" step="5" :value="Math.round(profile.osd.opacity * 100)" @input="setOpacity">
          <output>{{ t.graphics.percent(Math.round(profile.osd.opacity * 100)) }}</output>
        </label>
        <template v-for="item in PLACED_OSD_ITEMS" :key="item">
          <label v-if="profile.osd.show[item]" class="slider">
            <span>{{ t.osd.items[item] }}</span>
            <input
              type="range" min="0" max="100" step="5" :value="Math.round(osdOpacity(profile.osd, item) * 100)"
              @input="setItemOpacity(item, $event)"
            >
            <output>{{ t.graphics.percent(Math.round(osdOpacity(profile.osd, item) * 100)) }}</output>
          </label>
        </template>

        <h2>{{ t.osd.units }}</h2>
        <select
          :value="profile.osd.units" :aria-label="t.osd.units"
          @change="setOsd({ units: value($event) as Units })"
        >
          <option v-for="u in UNITS" :key="u" :value="u">{{ t.osd.unitNames[u] }}</option>
        </select>

        <h2>{{ t.osd.layout }}</h2>
        <p class="note">{{ t.osd.layoutNote }}</p>
        <button class="action" @click="emit('editLayout')">{{ t.osd.editLayout }}</button>
      </section>
    </div>
  </div>
</template>

<style scoped>
.settings {
  position: fixed; inset: 0; z-index: 8; display: flex; overflow: auto;
  /* Centred by auto margins: unlike place-items: center, a sheet taller than the screen
     still scrolls to its top (landscape phones). */
  padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
  background: #0b1a2ecc;
}
.sheet {
  margin: auto; width: min(560px, 100%); min-height: min(420px, 100%); color: #fff;
  font: 14px/1.5 system-ui, sans-serif; padding: 18px 20px; border-radius: 14px;
  background: #141a22f2; box-shadow: 0 12px 40px #000a; box-sizing: border-box;
}
header { display: flex; align-items: center; justify-content: space-between; }
h1 { margin: 0; font-size: 22px; }
h2 { margin: 16px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #9ab; }
button, select { font: inherit; color: inherit; cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: 0.45; }
select { max-width: 100%; min-height: 32px; margin-left: 6px; border-radius: 6px; border: 1px solid #fff3; background: #1d2530; }
h2 + select { margin-left: 0; }
.close { width: 40px; height: 40px; border-radius: 8px; border: 0; background: #ffffff14; font-size: 18px; }
.tabs { display: flex; gap: 6px; margin: 14px 0 6px; overflow-x: auto; }
.tabs button {
  flex: 1 0 auto; min-height: 38px; padding: 0 12px; border-radius: 8px;
  border: 1px solid #fff3; background: #ffffff0d; white-space: nowrap;
}
.tabs [aria-selected='true'] { border-color: #6cf; background: #6cf2; box-shadow: inset 0 0 0 1px #6cf; }
section { padding-top: 6px; }
label { display: block; margin: 10px 0; }
label.check { display: flex; gap: 8px; align-items: center; }
.note { color: #aab; font-size: 12px; line-height: 1.4; margin: 4px 0; overflow-wrap: anywhere; }
.sub { margin: -4px 0 6px 26px; display: flex; flex-wrap: wrap; gap: 0 16px; }
.sub label { margin: 4px 0; }
.slider { display: grid; grid-template-columns: 80px 1fr 48px; gap: 10px; align-items: center; margin: 6px 0; }
.slider output { text-align: right; font-variant-numeric: tabular-nums; }
.keys { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 6px 20px; margin-top: 8px; }
.keys div { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.keys button {
  min-width: 48px; min-height: 30px; padding: 0 10px; border-radius: 6px;
  border: 1px solid #fff3; background: #ffffff14; font-weight: 600;
}
.saved { padding: 6px 0; border-bottom: 1px solid #fff1; }
.saved-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; }
.saved-row .note { display: block; margin: 0; }
.saved-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.saved-actions button {
  min-height: 32px; padding: 0 10px; border-radius: 6px; border: 1px solid #fff3; background: #ffffff14;
}
.keys [aria-pressed='true'] { border-color: #6cf; background: #6cf2; font-weight: 400; }
.action {
  display: block; margin-top: 10px; min-height: 36px; padding: 0 14px; border-radius: 8px;
  border: 1px solid #fff3; background: #ffffff14;
}
</style>
