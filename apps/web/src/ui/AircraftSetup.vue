<script setup lang="ts">
// An aircraft's configuration, as on the bench at the field (core/setup.ts): what the player
// can set for this aircraft alone. Each change is saved as it is made.
import { computed, ref, watch } from 'vue';
import type { AircraftSpec } from '@f-light/core/aircraft';
import { CAMERA_TILT_MAX, cameraTilt, type AircraftSetup } from '@f-light/core/setup';
import { t } from '../i18n';

const props = defineProps<{ aircraft: AircraftSpec; setup: AircraftSetup }>();
const emit = defineEmits<{ change: [setup: AircraftSetup]; close: [] }>();

const look = computed(() => props.aircraft.flight?.look);
const name = computed(() => t.aircraft[props.aircraft.id as keyof typeof t.aircraft].name);

// The FPV camera's angle, degrees, while the slider moves; saved on release.
const tilt = ref<number | undefined>();
watch(() => [look.value, props.setup], () => {
  tilt.value = look.value && cameraTilt(look.value, props.setup);
}, { immediate: true });
const saveTilt = () => tilt.value !== undefined && emit('change', { ...props.setup, cameraTilt: tilt.value });
</script>

<template>
  <div class="setup" role="dialog" aria-modal="true" :aria-label="t.setupTitle(name)">
    <div class="sheet">
      <header>
        <h1>{{ t.setupTitle(name) }}</h1>
        <button class="close" :aria-label="t.close" @click="emit('close')">✕</button>
      </header>

      <template v-if="tilt !== undefined">
        <h2>{{ t.setupCamera }}</h2>
        <label class="slider">
          <span>{{ t.cameraTilt }}</span>
          <input v-model.number="tilt" type="range" min="0" :max="CAMERA_TILT_MAX" step="1" @change="saveTilt">
          <output>{{ t.degrees(tilt) }}</output>
        </label>
        <p class="explain">{{ t.cameraTiltNote }}</p>
      </template>

      <button class="defaults" :disabled="!Object.keys(setup).length" @click="emit('change', {})">
        {{ t.setupDefaults }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.setup {
  position: fixed; inset: 0; z-index: 7; display: flex; overflow: auto;
  padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
  background: #0b1a2e99;
}
.sheet {
  margin: auto; width: min(480px, 100%); color: #fff; font: 14px/1.5 system-ui, sans-serif;
  padding: 18px 20px; border-radius: 14px; background: #141a22f2; box-shadow: 0 12px 40px #000a;
  box-sizing: border-box;
}
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h1 { margin: 0; font-size: 20px; }
h2 { margin: 16px 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #9ab; }
button { font: inherit; color: inherit; cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: 0.45; }
.close { width: 40px; height: 40px; border-radius: 8px; border: 0; background: #ffffff14; font-size: 18px; }
.slider { display: flex; align-items: center; gap: 12px; }
.slider input { flex: 1; accent-color: #6cf; }
.slider output { min-width: 3ch; text-align: right; font-variant-numeric: tabular-nums; }
.explain { margin: 6px 0 0; color: #9ab; font-size: 12px; }
.defaults {
  display: block; margin-top: 20px; min-height: 36px; padding: 0 14px; border-radius: 8px;
  border: 1px solid #fff3; background: #ffffff14;
}
</style>
