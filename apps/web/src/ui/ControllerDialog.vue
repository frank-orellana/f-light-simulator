<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ControllerInfo } from '@f-light/core/controllerInfo';
import {
  auxOf, CONTROL_NAMES, copyMapping, DEFAULT_STICK_MODE, invertBinding, readControls, remapMode, STICK_MODES,
  type AuxName, type Binding, type ControlName, type Mapping, type StickMode,
} from '@f-light/core/input';
import { CONTROLLER_TYPES, withDeadZones, type ControllerProfile, type ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';
import { raw } from './live';
import { defaultControllerName } from './controllerName';
import LiveControls from './LiveControls.vue';
import RawChannels from './RawChannels.vue';
import AuxControls from './AuxControls.vue';
import GuidedCalibration from './GuidedCalibration.vue';
import SetupSticks from './SetupSticks.vue';

const props = defineProps<{
  deviceId: string; index: number; info: ControllerInfo; saved?: ControllerProfile;
  axes: number; // the controller's axis count: raw channels after these are buttons
  /** The player's other calibrated controllers, by name: a setup to start from. */
  others: { key: string; label: string; profile: ControllerProfile }[];
  stickMode: StickMode; // the pilot's mode, shared with Settings > Controls; changed on Save
}>();
const emit = defineEmits<{ save: [profile: ControllerProfile]; close: []; stickMode: [mode: StickMode] }>();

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
/** A controller with no setup yet starts in the guided calibration; Exit leads to the setup. */
const guided = ref(!props.saved?.mapping);
watch([type, name], () => { dirty.value = true; });
// Another mode: the controls swap between the physical sticks (see remapMode). Not after a
// guided calibration, whose mapping is already in the mode it was made in.
let keepMapping = false;
watch(mode, (now, was) => {
  if (mapping.value && !keepMapping) mapping.value = remapMode(mapping.value, was, now);
  keepMapping = false;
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

/** A guided calibration's result: the sticks and the switches it found; switches it skipped
 *  keep their old assignment. Saved at once (Save and fly). */
function guidedDone(m: Mapping, newType: ControllerType, newMode: StickMode) {
  mapping.value = withDeadZones({ ...auxOf(mapping.value), ...m }, newType);
  type.value = newType;
  if (newMode !== mode.value) { keepMapping = true; mode.value = newMode; }
  calibratedMode.value = newMode; // calibrated as the pilot flies now
  guided.value = false;
  save();
}

// The two virtual sticks: what the aircraft receives from this controller's draft mapping.
const live = computed(() => (mapping.value ? readControls(raw.value, mapping.value) : null));
/** Bound stick controls: the others show greyed, "not set". */
const bound = computed(() => Object.fromEntries(CONTROL_NAMES.map((n) => [n, !!mapping.value?.[n]])));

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

function invert(name: ControlName) {
  const b = mapping.value?.[name];
  if (!b) return;
  mapping.value![name] = invertBinding(b);
  dirty.value = true;
}
function setDead(name: ControlName, dead: number) {
  const b = mapping.value?.[name];
  if (!b) return;
  const { dead: _, ...rest } = b;
  mapping.value![name] = dead > 0 ? { ...rest, dead } : rest;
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
  emit('close');
}
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !guided.value) close(); };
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

      <template v-if="!guided">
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

        <template v-if="mapping && live">
          <div class="live"><SetupSticks :mode="mode" :controls="live" :set="bound" /></div>
          <p>{{ t.checkHelp }}</p>
          <LiveControls :mapping="mapping" :axes="axes" @invert="invert" @dead="setDead" />
          <AuxControls :mapping="mapping" :axes="axes" @bind="bindAux" />
        </template>
        <p v-else>{{ t.notCalibrated }}</p>

        <div class="actions">
          <button @click="guided = true">{{ t.guidedCalibration }}</button>
          <button class="primary" :disabled="!dirty" @click="save">{{ t.save }}</button>
          <button @click="close">{{ t.cancel }}</button>
        </div>
      </template>

      <RawChannels />
    </div>
    <GuidedCalibration
      v-if="guided" :type="type" :mode="mode" :name="name.trim() || placeholder" :axes="axes"
      @done="guidedDone" @exit="guided = false"
    />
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
.live { container-type: inline-size; height: 150px; margin: 4px 0 8px; --pad: min(34cqw, 110px); }
.note { margin: -4px 0 8px; color: #aab; font-size: 12px; }
.error { color: #ff8080; font-weight: bold; }
.copy { margin: 4px 0 10px; padding: 8px 10px; border-radius: 8px; background: #ffffff0d; }
.copy .note { margin: 6px 0 0; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
button { min-height: 30px; }
.primary { font-weight: bold; }
</style>
