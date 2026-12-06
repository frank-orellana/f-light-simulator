<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue';
import type { ControlName, Mapping } from '../core/input';
import { CONTROLLER_TYPES, type ControllerProfile, type ControllerType } from '../core/profile';
import { t } from '../i18n';
import { raw } from './live';
import { useCalibration } from './useCalibration';
import LiveControls from './LiveControls.vue';
import RawChannels from './RawChannels.vue';
import RadioAnimation, { type RadioFocus } from './RadioAnimation.vue';

const props = defineProps<{ deviceId: string; saved?: ControllerProfile }>();
const emit = defineEmits<{ save: [profile: ControllerProfile]; close: [] }>();

/** Controller types that have a guided calibration. */
const SUPPORTED: ControllerType[] = ['radio'];
const STEPS = 6; // sweep, centre, four controls

// Edits go to a draft; nothing is stored until Save.
const type = ref<ControllerType>(props.saved?.type ?? 'radio');
const mapping = ref<Mapping | null>(props.saved ? structuredClone(toRaw(props.saved.mapping)) : null);
const dirty = ref(false);
const phase = ref<'config' | 'guided'>('config');
watch(type, () => { dirty.value = true; });

const calibration = useCalibration(raw, (m) => {
  mapping.value = m;
  dirty.value = true;
  phase.value = 'config';
});
const { step, current, candidate, offCentre, canAdvance } = calibration;
watch(raw, calibration.update);

const focus = computed<RadioFocus>(() => {
  if (phase.value === 'config') return 'check';
  if (step.value === 1) return 'sweep';
  if (step.value === 2) return 'centre';
  return current.value;
});
const animMapping = computed<Partial<Mapping>>(() => {
  if (phase.value === 'config') return mapping.value ?? {};
  return candidate.value && current.value ? { [current.value]: candidate.value } : {};
});

function startGuided() {
  phase.value = 'guided';
  calibration.start();
}
function backToConfig() {
  calibration.cancel();
  phase.value = 'config';
}
function invert(name: ControlName) {
  const b = mapping.value?.[name];
  if (!b) return;
  b.sign = b.sign === 1 ? -1 : 1;
  dirty.value = true;
}
function save() {
  if (mapping.value) emit('save', { type: type.value, mapping: structuredClone(toRaw(mapping.value)) });
}
function close() {
  calibration.cancel();
  emit('close');
}
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
onMounted(() => addEventListener('keydown', onKey));
onBeforeUnmount(() => removeEventListener('keydown', onKey));
</script>

<template>
  <div class="backdrop" @click.self="close">
    <div class="dialog" role="dialog" aria-modal="true" :aria-label="t.controllerConfig">
      <h2>{{ t.controllerConfig }}</h2>
      <div class="device">{{ deviceId }}</div>

      <template v-if="phase === 'config'">
        <label>{{ t.controllerType }}
          <select v-model="type">
            <option v-for="kind in CONTROLLER_TYPES" :key="kind" :value="kind" :disabled="!SUPPORTED.includes(kind)">
              {{ SUPPORTED.includes(kind) ? t.controllerTypes[kind] : t.comingSoon(t.controllerTypes[kind]) }}
            </option>
          </select>
        </label>

        <template v-if="mapping">
          <RadioAnimation v-if="type === 'radio'" :focus="focus" :mapping="animMapping" />
          <p>{{ t.checkHelp }}</p>
          <LiveControls :mapping="mapping" @invert="invert" />
        </template>
        <p v-else>{{ t.notCalibrated }}</p>

        <div class="actions">
          <button :disabled="!SUPPORTED.includes(type)" @click="startGuided">{{ t.guidedCalibration }}</button>
          <button class="primary" :disabled="!dirty || !mapping" @click="save">{{ t.save }}</button>
          <button @click="close">{{ t.cancel }}</button>
        </div>
      </template>

      <template v-else>
        <div class="progress">{{ t.guidedCalibration }} · {{ t.stepOf(step, STEPS) }}</div>
        <RadioAnimation :focus="focus" :mapping="animMapping" />
        <div class="hint">{{ t.modeHint }}</div>
        <p v-if="step === 1">{{ t.sweep }}</p>
        <p v-else-if="step === 2">{{ t.centre }}</p>
        <template v-else-if="current">
          <p>{{ t.prompts[current] }}</p>
          <p class="detected">{{ candidate ? t.detected(candidate.channel) : t.waiting }}</p>
          <p v-if="offCentre" class="error">{{ t.notCentred }}</p>
        </template>
        <div class="actions">
          <button class="primary" :disabled="!canAdvance" @click="calibration.next">{{ t.next }}</button>
          <button @click="startGuided">{{ t.restart }}</button>
          <button @click="backToConfig">{{ t.back }}</button>
        </div>
      </template>

      <RawChannels />
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed; inset: 0; z-index: 10; display: grid; place-items: center;
  background: #0008; padding: 12px;
}
.dialog {
  width: min(400px, 100%); max-height: 100%; overflow: auto; box-sizing: border-box;
  padding: 16px 18px; border-radius: 12px; background: #1b1e22f2; color: #fff;
  font: 14px/1.5 system-ui, sans-serif; box-shadow: 0 10px 40px #000a;
}
h2 { margin: 0; font-size: 17px; }
.device { color: #aab; font-size: 12px; overflow-wrap: anywhere; margin-bottom: 10px; }
label { display: block; }
select { display: block; width: 100%; margin-top: 4px; min-height: 30px; }
.progress { color: #6cf; font-size: 12px; }
.hint { text-align: center; color: #aab; font-size: 12px; }
.detected { color: #9e9; font-style: italic; }
.error { color: #ff8080; font-weight: bold; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
button { min-height: 30px; }
.primary { font-weight: bold; }
</style>
