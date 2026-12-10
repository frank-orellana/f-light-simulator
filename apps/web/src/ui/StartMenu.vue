<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  AIRCRAFT, AIRCRAFT_CATEGORIES, AVAILABLE_MODES, FLIGHT_MODES, findAircraft, isFlyable,
  type AircraftCategory, type AircraftSpec, type FlightMode,
} from '@f-light/core/aircraft';
import { ASSIST_LEVELS, DEFAULT_ASSIST, isAssistLevel, type AssistLevel } from '@f-light/core/assist';
import { findMap, MAPS, type MapId } from '@f-light/core/maps';
import { CAMERA_TILT_MAX, cameraTilt, type AircraftSetup } from '@f-light/core/setup';
import { t } from '../i18n';

export interface FlightChoice { aircraft: string; mode: FlightMode; map?: string; assist?: AssistLevel }

/** closable: opened during a flight, which close returns to unchanged. */
/**
 * switchBound: the controller has a flight mode switch, which can pick another level in
 * flight; switchLevel: the level it picked, flown now instead of the one chosen here.
 */
/** setups: the player's setup of each aircraft, by id (setup.ts). */
const props = defineProps<{
  initial: FlightChoice; closable: boolean; switchBound?: boolean; switchLevel?: AssistLevel;
  setups: Record<string, AircraftSetup>;
}>();
/** change: each pick, kept even if the menu is closed without flying; setup: an aircraft's setup changed. */
const emit = defineEmits<{
  fly: [choice: FlightChoice]; change: [choice: FlightChoice]; setup: [aircraft: string, setup: AircraftSetup];
  settings: []; close: [];
}>();

const category = ref<AircraftCategory>(findAircraft(props.initial.aircraft)?.category ?? 'airplane');
const aircraft = ref<string | null>(props.initial.aircraft);
const mode = ref<FlightMode>(props.initial.mode);
const map = ref(findMap(props.initial.map).id);
const assist = ref<AssistLevel>(isAssistLevel(props.initial.assist) ? props.initial.assist : DEFAULT_ASSIST);
const place = (id: string) => t.maps[id as MapId];

const inCategory = computed(() => AIRCRAFT.filter((a) => a.category === category.value));
const selected = computed(() => (aircraft.value ? findAircraft(aircraft.value) : undefined));
const canFly = computed(() =>
  !!selected.value && isFlyable(selected.value) && AVAILABLE_MODES.includes(mode.value));

const text = (a: AircraftSpec) => t.aircraft[a.id as keyof typeof t.aircraft];

// The selected aircraft's FPV camera angle, degrees, while the slider moves; saved on release.
const tilt = ref<number | undefined>();
watch([selected, () => props.setups], () => {
  const look = selected.value?.flight?.look;
  tilt.value = look && cameraTilt(look, props.setups[selected.value!.id]);
}, { immediate: true });
function setTilt() {
  if (!selected.value || tilt.value === undefined) return;
  emit('setup', selected.value.id, { ...props.setups[selected.value.id], cameraTilt: tilt.value });
}

function pickCategory(c: AircraftCategory) {
  category.value = c;
  if (selected.value?.category !== c) aircraft.value = inCategory.value.find(isFlyable)?.id ?? null;
}
const changed = () => {
  if (aircraft.value) emit('change', { aircraft: aircraft.value, mode: mode.value, map: map.value, assist: assist.value });
};
watch([aircraft, mode, map, assist], changed);
/** A level tapped: also the one already chosen, to take it back from the switch. */
function pickLevel(a: AssistLevel) {
  if (a === assist.value) changed();
  else assist.value = a;
}
function fly() {
  if (canFly.value && aircraft.value) emit('fly', { aircraft: aircraft.value, mode: mode.value, map: map.value, assist: assist.value });
}
</script>

<template>
  <div class="start">
    <div class="sheet">
      <header>
        <h1>{{ t.title }}</h1>
        <div class="actions">
          <button class="settings" @click="emit('settings')">{{ t.settings }}</button>
          <button v-if="closable" class="close" :aria-label="t.close" :title="t.close" @click="emit('close')">✕</button>
        </div>
      </header>

      <h2>{{ t.mapLabel }}</h2>
      <div class="cards" role="group" :aria-label="t.mapLabel">
        <button
          v-for="m in MAPS" :key="m.id" class="card" :aria-pressed="m.id === map" @click="map = m.id"
        >
          <span class="name">{{ place(m.id).name }}</span>
          <span class="desc">{{ place(m.id).description }}</span>
        </button>
      </div>
      <p v-if="findMap(map).imageryCredit" class="credit">{{ t.imageryCredit(findMap(map).imageryCredit!) }}</p>
      <p v-if="findMap(map).terrainCredit" class="credit">{{ t.terrainCredit(findMap(map).terrainCredit!) }}</p>

      <h2>{{ t.aircraftType }}</h2>
      <div class="tabs" role="group" :aria-label="t.aircraftType">
        <button
          v-for="c in AIRCRAFT_CATEGORIES" :key="c" :aria-pressed="c === category"
          @click="pickCategory(c)"
        >{{ t.categories[c] }}</button>
      </div>

      <h2>{{ t.aircraftLabel }}</h2>
      <div class="cards" role="group" :aria-label="t.aircraftLabel">
        <button
          v-for="a in inCategory" :key="a.id" class="card" :disabled="!isFlyable(a)"
          :aria-pressed="a.id === aircraft" @click="aircraft = a.id"
        >
          <span class="name">{{ text(a).name }}</span>
          <span v-if="!isFlyable(a)" class="badge">{{ t.soon }}</span>
          <span class="desc">{{ text(a).description }}</span>
          <span class="specs">{{ t.specs(a.span.toFixed(2), a.mass.toFixed(a.mass < 0.1 ? 3 : 1)) }}</span>
        </button>
      </div>

      <h2>{{ t.assistLabel }}</h2>
      <div class="cards modes" role="group" :aria-label="t.assistLabel">
        <button
          v-for="a in ASSIST_LEVELS" :key="a" class="card" :aria-pressed="a === assist" @click="pickLevel(a)"
        >
          <span class="name">{{ t.assists[a].name }}</span>
          <span v-if="a === switchLevel" class="badge switch">{{ t.assistSwitchBadge }}</span>
          <span class="desc">{{ t.assists[a].description }}</span>
        </button>
      </div>
      <p v-if="switchBound" class="note">{{ t.assistSwitchNote }}</p>

      <template v-if="tilt !== undefined">
        <h2>{{ t.setupLabel }}</h2>
        <label class="slider">
          <span>{{ t.cameraTilt }}</span>
          <input v-model.number="tilt" type="range" min="0" :max="CAMERA_TILT_MAX" step="1" @change="setTilt">
          <output>{{ t.degrees(tilt) }}</output>
        </label>
        <p class="explain">{{ t.cameraTiltNote }}</p>
      </template>

      <h2>{{ t.flightMode }}</h2>
      <div class="cards modes" role="group" :aria-label="t.flightMode">
        <button
          v-for="m in FLIGHT_MODES" :key="m" class="card" :disabled="!AVAILABLE_MODES.includes(m)"
          :aria-pressed="m === mode" @click="mode = m"
        >
          <span class="name">{{ t.modes[m].name }}</span>
          <span v-if="!AVAILABLE_MODES.includes(m)" class="badge">{{ t.soon }}</span>
          <span class="desc">{{ t.modes[m].description }}</span>
        </button>
      </div>

      <button class="fly" :disabled="!canFly" @click="fly">{{ t.fly }}</button>
    </div>
  </div>
</template>

<style scoped>
.start {
  position: fixed; inset: 0; z-index: 5; display: flex; overflow: auto;
  /* Centred by auto margins: unlike place-items: center, a sheet taller than the screen
     still scrolls to its top (landscape phones). */
  padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
  background: linear-gradient(#0b1a2ecc, #0b1a2e99);
}
.sheet {
  margin: auto; width: min(640px, 100%); color: #fff; font: 14px/1.4 system-ui, sans-serif;
  padding: 18px 20px; border-radius: 14px; background: #141a22e6; box-shadow: 0 12px 40px #000a;
  box-sizing: border-box;
}
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
h1 { margin: 0; font-size: 22px; }
.actions { display: flex; gap: 6px; }
.close { width: 36px; height: 36px; border-radius: 8px; border: 0; background: #ffffff14; font-size: 16px; }
.settings { min-height: 36px; padding: 0 14px; border-radius: 8px; border: 1px solid #fff3; background: #ffffff14; }
h2 { margin: 16px 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #9ab; }
button { font: inherit; color: inherit; cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: 0.45; }
.tabs { display: flex; gap: 6px; }
.tabs button {
  flex: 1; min-height: 38px; border-radius: 8px; border: 1px solid #fff3; background: #ffffff0d;
}
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px; }
.card {
  position: relative; display: flex; flex-direction: column; gap: 4px; text-align: left;
  padding: 10px 12px; border-radius: 10px; border: 1px solid #fff3; background: #ffffff0d;
}
[aria-pressed='true'] { border-color: #6cf; background: #6cf2; box-shadow: inset 0 0 0 1px #6cf; }
.name { font-weight: 600; }
.desc { color: #ccd; font-size: 13px; }
.specs { color: #9ab; font-size: 12px; }
.credit { margin: 6px 0 0; color: #9ab; font-size: 11px; }
.note { margin: 6px 0 0; color: #6cf; font-size: 12px; }
.explain { margin: 6px 0 0; color: #9ab; font-size: 12px; }
.slider { display: flex; align-items: center; gap: 12px; }
.slider input { flex: 1; accent-color: #6cf; }
.slider output { min-width: 3ch; text-align: right; font-variant-numeric: tabular-nums; }
.badge.switch { background: #6cf3; color: #6cf; }
.badge {
  position: absolute; top: 8px; right: 8px; padding: 1px 6px; border-radius: 6px;
  font-size: 11px; background: #fff2;
}
.fly {
  display: block; width: 100%; margin-top: 18px; min-height: 44px; border-radius: 10px;
  border: 0; background: #2a8cff; font-weight: 700; font-size: 16px;
}
</style>
