<script setup lang="ts">
import { computed } from 'vue';
import { CONTROL_NAMES, controlsByChannel, type ControlName, type InputName, type Mapping } from '@f-light/core/input';
import { t } from '../i18n';
import { raw } from './live';

/** axes: the controller's axis count; the raw channels after these are buttons. mapping: the
 *  draft setup, to mark the assigned inputs and what each drives. */
const props = defineProps<{ axes: number; mapping: Mapping }>();

const isStick = (n: InputName): n is ControlName => (CONTROL_NAMES as string[]).includes(n);
const drives = computed(() => {
  const out = new Map<number, string>();
  for (const [channel, names] of controlsByChannel(props.mapping)) {
    out.set(channel, names.map((n) => (isStick(n) ? t.controls[n] : t.auxControls[n])).join(', '));
  }
  return out;
});
</script>

<template>
  <p class="muted">{{ t.setupScreen.rawNote }}</p>
  <div class="raw">
    <div v-for="(value, i) in raw" :key="i" :class="{ on: value, set: drives.has(i) }" :title="drives.get(i)">
      {{ i < axes ? t.inputNames.axis(i + 1) : t.inputNames.button(i - axes + 1) }}: {{ value.toFixed(2) }}
      <small v-if="drives.has(i)">{{ drives.get(i) }}</small>
    </div>
  </div>
</template>

<style scoped>
.muted { color: #a9bac9; font-size: 12px; }
.raw { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 4px; font: 12px ui-monospace, monospace; }
.raw div { padding: 5px 8px; border-radius: 6px; background: #17222e; color: #a9bac9; box-shadow: inset 0 0 0 1px transparent; }
.raw .on { color: #3ecf8e; }
.raw .set { box-shadow: inset 0 0 0 1px #4a90d9; }
.raw small { display: block; margin-top: 2px; font: 11px system-ui, sans-serif; color: #7f93a6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
