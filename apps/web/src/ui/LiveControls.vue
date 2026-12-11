<script setup lang="ts">
import { computed } from 'vue';
import { CONTROL_NAMES, readControls, type ControlName, type Mapping } from '@f-light/core/input';
import { t } from '../i18n';
import { inputLabel } from './inputLabel';
import { raw } from './live';

const props = defineProps<{ mapping: Mapping; axes: number }>();
defineEmits<{ invert: [name: ControlName] }>();

const values = computed(() => readControls(raw.value, props.mapping));
</script>

<template>
  <div v-for="name in CONTROL_NAMES" :key="name" class="row">
    <span>{{ t.controls[name] }}</span>
    <meter :min="name === 'throttle' ? 0 : -1" max="1" :value="values[name]" />
    <span class="value">{{ values[name].toFixed(2) }}</span>
    <span class="channel">{{ inputLabel(mapping[name], axes) }}</span>
    <button @click="$emit('invert', name)">{{ t.invert }}</button>
  </div>
</template>

<style scoped>
.row { display: grid; grid-template-columns: 76px 1fr 40px minmax(0, 1.2fr) auto; gap: 8px; align-items: center; }
meter { width: 100%; }
.value { text-align: right; font-variant-numeric: tabular-nums; }
.channel { color: #aab; font-size: 12px; }
button { min-height: 28px; }
</style>
