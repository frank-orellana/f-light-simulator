<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ControllerInfo } from '@f-light/core/controllerInfo';
import {
  auxOf, copyMapping, DEFAULT_STICK_MODE, invertBinding, remapMode, STICK_MODES,
  type AuxName, type Binding, type ControlName, type Mapping, type StickMode,
} from '@f-light/core/input';
import { CONTROLLER_TYPES, type ControllerProfile, type ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';
import { raw } from './live';
import { defaultControllerName } from './controllerName';
import { useCalibration } from './useCalibration';
import LiveControls from './LiveControls.vue';
import RawChannels from './RawChannels.vue';
import RadioAnimation, { type RadioFocus } from './RadioAnimation.vue';
import AuxControls from './AuxControls.vue';

const props = defineProps<{
  deviceId: string; index: number; info: ControllerInfo; saved?: ControllerProfile;
  /** The player's other calibrated controllers, by name: a setup to start from. */
  others: { key: string; label: string; profile: ControllerProfile }[];
  stickMode: StickMode; // the pilot's mode, shared with Settings > Controls; changed on Save
}>();
const emit = defineEmits<{ save: [profile: ControllerProfile]; close: []; stickMode: [mode: StickMode] }>();

const STEPS = 6; // sweep, centre, four controls

// Edits go to a draft; nothing is stored until Save.
const type = ref<ControllerType>(props.saved?.type ?? props.info.type ?? 'radio');
const name = ref(props.saved?.name ?? '');
// The pilot's mode is a draft here too, applied on Save. The draft mapping is edited as
// flown, in that mode; it is saved in the mode the controller was calibrated in.
const mode = ref<StickMode>(props.stickMode);
const calibratedMode = ref<StickMode>(props.saved?.mode ?? DEFAULT_STICK_MODE);
const saved = props.saved?.mapping;
const mapping = ref<Mapping | null>(saved ? remapMode(copyMapping(saved), calibratedMode.value, mode.value) : null);
const dirty = ref(false);
const phase = ref<'config' | 'guided'>('config');
watch([type, name], () => { dirty.value = true; });
// Another mode: the controls swap between the physical sticks (see remapMode).
watch(mode, (now, was) => {
  if (mapping.value) mapping.value = remapMode(mapping.value, was, now);
  dirty.value = true;
});
/** A radio flown in another mode than it was calibrated in: worth a reminder (see the note). */
const modeMismatch = computed(() => type.value === 'radio' && !!mapping.value && calibratedMode.value !== mode.value);

const placeholder = computed(() => defaultControllerName(props.info, props.index, type.value));
const usbIds = computed(() => {
  const { vendor, vendorId, productId, relay } = props.info;
  const maker = relay ? t.relayedBy(relay.firmware, relay.board) : vendor;
  return [maker, vendorId && productId && `${vendorId}:${productId}`].filter(Boolean).join(' · ');
});

const calibration = useCalibration(raw, (m) => {
  mapping.value = { ...m, ...auxOf(mapping.value) }; // switches stay assigned
  calibratedMode.value = mode.value; // calibrated as the pilot flies now
  dirty.value = true;
  phase.value = 'config';
});
const { step, current, candidate, oneWay, half, canAdvance, countdown } = calibration;
watch(raw, calibration.update);

const focus = computed<RadioFocus>(() => {
  if (phase.value === 'config') return 'check';
  if (step.value === 1) return 'sweep';
  if (step.value === 2) return 'centre';
  return current.value;
});
const animMapping = computed<Partial<Mapping>>(() => {
  if (phase.value === 'config') return mapping.value ?? {};
  const b = half.value && candidate.value ? { ...half.value, opposite: candidate.value } : candidate.value;
  return b && current.value ? { [current.value]: b } : {};
});

// Another controller's setup as a starting point: its calibration, switches and type.
const copyKey = ref('');
function copyFrom() {
  const other = props.others.find((o) => o.key === copyKey.value)?.profile;
  if (!other?.mapping) return;
  mapping.value = remapMode(copyMapping(other.mapping), other.mode ?? DEFAULT_STICK_MODE, mode.value);
  calibratedMode.value = mode.value;
  type.value = other.type;
  copyKey.value = '';
  dirty.value = true;
}

function startGuided() {
  phase.value = 'guided';
  calibration.start();
}
/** Back one step; from the first, out of the guided calibration. */
function back() {
  if (calibration.back()) return;
  calibration.cancel();
  phase.value = 'config';
}
function invert(name: ControlName) {
  const b = mapping.value?.[name];
  if (!b) return;
  mapping.value![name] = invertBinding(b);
  dirty.value = true;
}
function bindAux(name: AuxName, b: Binding | undefined) {
  if (!mapping.value) return;
  if (b) mapping.value[name] = b;
  else delete mapping.value[name];
  dirty.value = true;
}
function save() {
  emit('save', {
    type: type.value,
    name: name.value.trim() || undefined,
    mapping: mapping.value ? copyMapping(remapMode(mapping.value, mode.value, calibratedMode.value)) : undefined,
    mode: calibratedMode.value,
  });
  if (mode.value !== props.stickMode) emit('stickMode', mode.value);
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
      <label>{{ t.controllerName }}
        <input v-model="name" :placeholder="placeholder" maxlength="40">
      </label>
      <div class="device">{{ deviceId }}<template v-if="usbIds"><br>{{ usbIds }}</template></div>

      <template v-if="phase === 'config'">
        <label>{{ t.controllerType }}
          <select v-model="type">
            <option v-for="kind in CONTROLLER_TYPES" :key="kind" :value="kind">
              {{ kind === info.type ? t.detectedType(t.controllerTypes[kind]) : t.controllerTypes[kind] }}
            </option>
          </select>
        </label>
        <label>{{ t.stickMode }}
          <select v-model.number="mode">
            <option v-for="m in STICK_MODES" :key="m" :value="m">{{ t.stickModes[m] }}</option>
          </select>
        </label>
        <p v-if="modeMismatch" class="note">{{ t.radioModeMismatch(calibratedMode) }}</p>
        <p v-else class="note">{{ t.stickModeShared }}</p>

        <div v-if="others.length" class="copy">
          <label>{{ t.copySetupFrom }}
            <select v-model="copyKey">
              <option value="" disabled>{{ t.chooseController }}</option>
              <option v-for="o in others" :key="o.key" :value="o.key">{{ o.label }}</option>
            </select>
          </label>
          <button :disabled="!copyKey" @click="copyFrom">{{ t.copySetup }}</button>
          <p class="note">{{ t.copySetupNote }}</p>
        </div>

        <template v-if="mapping">
          <RadioAnimation v-if="type === 'radio'" :focus="focus" :mapping="animMapping" :mode="mode" />
          <p>{{ t.checkHelp }}</p>
          <LiveControls :mapping="mapping" @invert="invert" />
          <AuxControls :mapping="mapping" @bind="bindAux" />
        </template>
        <p v-else>{{ t.notCalibrated }}</p>

        <div class="actions">
          <button @click="startGuided">{{ t.guidedCalibration }}</button>
          <button class="primary" :disabled="!dirty" @click="save">{{ t.save }}</button>
          <button @click="close">{{ t.cancel }}</button>
        </div>
      </template>

      <template v-else>
        <div class="progress">{{ t.guidedCalibration }} · {{ t.stepOf(step, STEPS) }}</div>
        <template v-if="type === 'radio'">
          <RadioAnimation :focus="focus" :mapping="animMapping" :mode="mode" />
          <div class="hint">{{ t.modeHint(mode) }}</div>
        </template>
        <p v-if="step === 1">{{ t.sweep }}</p>
        <p v-else-if="step === 2">{{ t.centre }}</p>
        <template v-else-if="current">
          <p>{{ half ? t.otherWay : t.prompts[current] }}</p>
          <p class="detected">{{ candidate ? t.detected(candidate.channel) : t.waiting }}</p>
          <p v-if="candidate" class="note">{{ t.autoNext(countdown) }}</p>
          <p v-if="oneWay" class="note">{{ t.oneWay }}</p>
        </template>
        <div class="actions">
          <button class="primary" :disabled="!canAdvance" @click="calibration.next">{{ t.next }}</button>
          <button @click="startGuided">{{ t.restart }}</button>
          <button @click="back">{{ t.back }}</button>
        </div>
      </template>

      <RawChannels />
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed; inset: 0; z-index: 10; display: flex; overflow: auto;
  /* Centred by auto margins: unlike place-items: center, a sheet taller than the screen
     still scrolls to its top (landscape phones). */
  background: #0008; padding: 12px;
}
.dialog {
  margin: auto; width: min(400px, 100%); max-height: 100%; overflow: auto; box-sizing: border-box;
  padding: 16px 18px; border-radius: 12px; background: #1b1e22f2; color: #fff;
  font: 14px/1.5 system-ui, sans-serif; box-shadow: 0 10px 40px #000a;
}
h2 { margin: 0 0 8px; font-size: 17px; }
.device { color: #aab; font-size: 12px; overflow-wrap: anywhere; margin: -4px 0 10px; }
label { display: block; }
select, input { display: block; width: 100%; margin: 4px 0 8px; min-height: 30px; box-sizing: border-box; }
.progress { color: #6cf; font-size: 12px; }
.note { margin: -4px 0 8px; color: #aab; font-size: 12px; }
.hint { text-align: center; color: #aab; font-size: 12px; }
.detected { color: #9e9; font-style: italic; }
.error { color: #ff8080; font-weight: bold; }
.copy { margin: 4px 0 10px; padding: 8px 10px; border-radius: 8px; background: #ffffff0d; }
.copy .note { margin: 6px 0 0; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
button { min-height: 30px; }
.primary { font-weight: bold; }
</style>
