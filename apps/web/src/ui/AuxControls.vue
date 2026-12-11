<script setup lang="ts">
// Switches and levers (AUX_CONTROLS): shows each one's live value and lets the player
// assign it to a channel by moving it, invert it or clear it.
import { computed } from 'vue';
import {
  AUX_CONTROLS, AUX_NAMES, CONTROL_NAMES, readControls,
  type AuxName, type Binding, type Mapping, type SwitchSteps,
} from '@f-light/core/input';
import { assistFromSwitch } from '@f-light/core/assist';
import { t } from '../i18n';
import { inputLabel } from './inputLabel';
import { raw } from './live';
import { steppable, useAuxAssign } from './useAuxAssign';

const props = defineProps<{ mapping: Mapping; axes: number }>();
/** A new binding for a control, or undefined to clear it. */
const emit = defineEmits<{ bind: [name: AuxName, binding: Binding | undefined] }>();

// Its own stepping state, so a button that steps a switch shows it stepping here too.
const steps: SwitchSteps = {};
const values = computed(() => readControls(raw.value, props.mapping, steps).aux ?? {});

/** The value as the player thinks of it: "2 of 3" for a switch, a percentage for a lever. */
function shown(name: AuxName) {
  const v = values.value[name];
  if (v === undefined) return t.notAssigned;
  const spec = AUX_CONTROLS[name];
  if (name === 'flightMode') return t.assists[assistFromSwitch(v, 'trainer')].name;
  return spec.kind === 'switch' ? t.switchPosition(v + 1, spec.positions) : t.graphics.percent(Math.round(v * 100));
}

// Assigning by moving it, skipping channels other controls already use.
const used = (name: AuxName) => [
  ...CONTROL_NAMES.map((n) => props.mapping[n].channel),
  ...AUX_NAMES.filter((n) => n !== name).flatMap((n) => props.mapping[n]?.channel ?? []),
];
const { assigning, candidate, countdown, start, done, cancel } = useAuxAssign(raw, used, (name, b) => emit('bind', name, b));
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
    <p class="detected">{{ candidate ? t.guided.got(inputLabel(candidate, axes)) : t.waiting }}</p>
    <p v-if="candidate" class="note">{{ t.autoNext(countdown) }}</p>
    <button class="primary" :disabled="!candidate" @click="done">{{ t.assignDone }}</button>
    <button @click="cancel">{{ t.cancel }}</button>
  </div>

  <template v-else>
    <div v-for="name in AUX_NAMES" :key="name" class="row">
      <span>{{ t.auxControls[name] }}</span>
      <span class="value" :class="{ none: !mapping[name] }">{{ shown(name) }}</span>
      <span class="channel">{{ mapping[name] ? inputLabel(mapping[name]!, axes) : '' }}</span>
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
.row { display: grid; grid-template-columns: 1fr 64px minmax(0, 1fr) auto; gap: 8px; align-items: center; margin: 4px 0; }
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
