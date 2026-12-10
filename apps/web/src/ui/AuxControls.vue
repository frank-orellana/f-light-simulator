<script setup lang="ts">
// Switches and levers (AUX_CONTROLS): shows each one's live value and lets the player
// assign it to a channel by moving it, invert it or clear it.
import { computed, ref, shallowRef, watch } from 'vue';
import {
  AUX_CONTROLS, AUX_NAMES, CONTROL_NAMES, detectAux, readControls, updateRanges,
  type AuxName, type Binding, type Mapping, type Range, type SwitchSteps,
} from '@f-light/core/input';
import { assistFromSwitch } from '@f-light/core/assist';
import { t } from '../i18n';
import { raw } from './live';
import { useAutoNext } from './useCalibration';

const props = defineProps<{ mapping: Mapping }>();
/** A new binding for a control, or undefined to clear it. */
const emit = defineEmits<{ bind: [name: AuxName, binding: Binding | undefined] }>();

// Its own stepping state, so a button that steps a switch shows it stepping here too.
const steps: SwitchSteps = {};
const values = computed(() => readControls(raw.value, props.mapping, steps).aux ?? {});

/** A switch that holds a position (not a press action): it can be stepped by a button. */
const steppable = (name: AuxName) => { const spec = AUX_CONTROLS[name]; return spec.kind === 'switch' && !('press' in spec); };

/** The value as the player thinks of it: "2 of 3" for a switch, a percentage for a lever. */
function shown(name: AuxName) {
  const v = values.value[name];
  if (v === undefined) return t.notAssigned;
  const spec = AUX_CONTROLS[name];
  if (name === 'flightMode') return t.assists[assistFromSwitch(v, 'trainer')].name;
  return spec.kind === 'switch' ? t.switchPosition(v + 1, spec.positions) : t.graphics.percent(Math.round(v * 100));
}

// Assigning: from the moment Assign is pressed, every channel's travel is recorded. Done, or
// a few seconds with no new travel, takes the one that moved furthest, skipping channels
// other controls already use.
const assigning = ref<AuxName | null>(null);
const candidate = shallowRef<Binding | null>(null);
let rest: number[] = [];
let ranges: Range[] = [];

const usedChannels = computed(() => [
  ...CONTROL_NAMES.map((n) => props.mapping[n].channel),
  ...AUX_NAMES.filter((n) => n !== assigning.value).flatMap((n) => props.mapping[n]?.channel ?? []),
]);

const { countdown, tick } = useAutoNext(() => done());

watch(raw, (now) => {
  if (!assigning.value) return;
  ranges = updateRanges(ranges, now);
  const b = detectAux(rest, ranges, usedChannels.value);
  const c = candidate.value;
  // Replace only on a real change, so the dialog does not re-render every frame.
  const changed = !!b && (!c || b.channel !== c.channel || b.min !== c.min || b.max !== c.max);
  if (changed) candidate.value = b;
  if (candidate.value) tick(changed);
});

function start(name: AuxName) {
  assigning.value = name;
  rest = [...raw.value];
  ranges = [];
  candidate.value = null;
}
function done() {
  const name = assigning.value, b = candidate.value;
  if (name && b) {
    // A button: travels 0..1 and is let go again by now. It steps a switch on each press,
    // or the switch would only hold its position while pressed.
    const button = b.min === 0 && b.max === 1 && (raw.value[b.channel] ?? 0) === b.rest;
    emit('bind', name, steppable(name) && button ? { ...b, step: true } : b);
  }
  assigning.value = null;
}
function toggleStep(name: AuxName) {
  const b = props.mapping[name];
  if (!b) return;
  const { step: _, ...rest } = b;
  emit('bind', name, b.step ? rest : { ...b, step: true });
}
/** A flight mode button's presses also stop at Easy. */
function toggleEasy() {
  const b = props.mapping.flightMode;
  if (!b) return;
  const { easy: _, ...rest } = b;
  emit('bind', 'flightMode', b.easy ? rest : { ...b, easy: true });
}
function invert(name: AuxName) {
  const b = props.mapping[name];
  if (b) emit('bind', name, { ...b, sign: b.sign === 1 ? -1 : 1 });
}
</script>

<template>
  <h3>{{ t.auxTitle }}</h3>
  <p class="note">{{ t.auxNote }}</p>

  <div v-if="assigning" class="assigning">
    <p>{{ t.assignHelp(t.auxControls[assigning]) }}</p>
    <p class="detected">{{ candidate ? t.detected(candidate.channel) : t.waiting }}</p>
    <p v-if="candidate" class="note">{{ t.autoNext(countdown) }}</p>
    <button class="primary" :disabled="!candidate" @click="done">{{ t.assignDone }}</button>
    <button @click="assigning = null">{{ t.cancel }}</button>
  </div>

  <template v-else>
    <div v-for="name in AUX_NAMES" :key="name" class="row">
      <span>{{ t.auxControls[name] }}</span>
      <span class="value" :class="{ none: !mapping[name] }">{{ shown(name) }}</span>
      <span class="channel">{{ mapping[name] ? t.channel(mapping[name].channel) : '' }}</span>
      <span class="buttons">
        <button @click="start(name)">{{ t.assign }}</button>
        <template v-if="mapping[name]">
          <label v-if="steppable(name)" class="step" :title="t.stepSwitchNote">
            <input type="checkbox" :checked="!!mapping[name]!.step" @change="toggleStep(name)"> {{ t.stepSwitch }}
          </label>
          <label v-if="name === 'flightMode' && mapping[name]!.step" class="step" :title="t.stepEasyNote">
            <input type="checkbox" :checked="!!mapping[name]!.easy" @change="toggleEasy"> {{ t.stepEasy }}
          </label>
          <button @click="invert(name)">{{ t.invert }}</button>
          <button @click="emit('bind', name, undefined)">{{ t.clear }}</button>
        </template>
      </span>
    </div>
  </template>
</template>

<style scoped>
h3 { margin: 14px 0 2px; font-size: 14px; }
.note { margin: 0 0 6px; color: #aab; font-size: 12px; }
.row { display: grid; grid-template-columns: 1fr 64px 40px auto; gap: 8px; align-items: center; margin: 4px 0; }
.value { font-variant-numeric: tabular-nums; }
.none, .channel { color: #aab; font-size: 12px; }
.buttons { display: flex; gap: 4px; justify-content: end; align-items: center; }
.step { font-size: 12px; color: #ccd; white-space: nowrap; }
.assigning { padding: 8px 10px; border-radius: 8px; background: #ffffff0d; }
.assigning p { margin: 0 0 6px; }
.assigning button { margin-right: 6px; }
.detected { color: #9e9; font-style: italic; }
button { min-height: 28px; }
.primary { font-weight: bold; }
</style>
