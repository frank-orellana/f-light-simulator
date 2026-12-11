<script setup lang="ts">
import { computed } from 'vue';
import { CONTROL_NAMES, readControls, type ControlName, type Mapping } from '@f-light/core/input';
import { t } from '../i18n';
import { inputLabel } from './inputLabel';
import { raw } from './live';

const props = defineProps<{ mapping: Mapping; axes: number }>();
/** dead: the new dead zone, a share of travel each side of rest. */
const emit = defineEmits<{ invert: [name: ControlName]; dead: [name: ControlName, dead: number] }>();

const values = computed(() => readControls(raw.value, props.mapping));
/** A stick that rests a little off centre (worn or loose) reads as centre within its dead zone. */
const deadPercent = (name: ControlName) => Math.round((props.mapping[name]?.dead ?? 0) * 100);
const setDead = (name: ControlName, e: Event) => emit('dead', name, Number((e.target as HTMLInputElement).value) / 100);
</script>

<template>
  <div v-for="name in CONTROL_NAMES" :key="name" class="row">
    <span>{{ t.controls[name] }}</span>
    <template v-if="mapping[name]">
      <meter :min="name === 'throttle' ? 0 : -1" max="1" :value="values[name]" />
      <span class="value">{{ values[name].toFixed(2) }}</span>
      <span class="channel">{{ inputLabel(mapping[name]!, axes) }}</span>
      <button @click="emit('invert', name)">{{ t.invert }}</button>
      <label v-if="name !== 'throttle' && !mapping[name]!.hat" class="dead">
        {{ t.deadZone(deadPercent(name)) }}
        <input type="range" min="0" max="20" step="1" :value="deadPercent(name)" @input="setDead(name, $event)">
      </label>
    </template>
    <!-- Not on this controller: keys or touch cover it. The guided calibration can add it. -->
    <span v-else class="unset">{{ t.notOnController }}</span>
  </div>
</template>

<style scoped>
.row { display: grid; grid-template-columns: minmax(0, 1.4fr) 1fr 40px minmax(0, 1.2fr) auto; gap: 2px 8px; align-items: center; margin-bottom: 4px; }
meter { width: 100%; }
.value { text-align: right; font-variant-numeric: tabular-nums; }
.channel, .unset { color: #aab; font-size: 12px; }
.unset { grid-column: 2 / -1; }
.dead { grid-column: 2 / -1; display: flex; gap: 8px; align-items: center; color: #aab; font-size: 12px; white-space: nowrap; }
.dead input { flex: 1; min-width: 0; margin: 0; }
button { min-height: 28px; }
</style>
