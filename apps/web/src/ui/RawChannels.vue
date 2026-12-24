<script setup lang="ts">
import { computed } from 'vue';
import { controlsByChannel, type Mapping } from '@f-light/core/input';
import { t } from '../i18n';
import { inputDoes } from './auxValue';
import { raw } from './live';
import { selectedKnown } from '../input/knownControllers';
import { useMovedInputs } from './movedInputs';

defineOptions({ live: true }); // follows every frame, as it should (dev/renderGuard.ts)

/** axes: the controller's axis count; the raw channels after these are buttons. mapping: the
 *  draft setup, to mark the assigned inputs and what each drives. */
const props = defineProps<{ axes: number; mapping: Mapping }>();

/** Channels just pressed or moved: lit up, so the one being used stands out. */
const moved = useMovedInputs(() => props.mapping).channels;

const channelName = (i: number) => (i < props.axes ? t.inputNames.axis(i + 1) : t.inputNames.button(i - props.axes + 1));
/** The maker's name for it, unless it only says the same. */
const makerName = (i: number) => { const n = selectedKnown.value?.names.get(i); return n === channelName(i) ? undefined : n; };
const drives = computed(() => {
  const out = new Map<number, string>();
  for (const [channel, names] of controlsByChannel(props.mapping)) {
    out.set(channel, names.map((n) => inputDoes(props.mapping, n, channel)).join(', '));
  }
  return out;
});
</script>

<template>
  <p class="muted">{{ t.setupScreen.rawNote }}</p>
  <div class="raw">
    <div v-for="(value, i) in raw" :key="i" :class="{ on: value, set: drives.has(i), hot: moved.has(i) }" :title="drives.get(i)">
      <b v-if="makerName(i)" class="maker">{{ makerName(i) }}</b>
      {{ channelName(i) }}: {{ value.toFixed(2) }}
      <small v-if="drives.has(i)">{{ drives.get(i) }}</small>
    </div>
  </div>
</template>

<style scoped>
.muted { color: #a9bac9; font-size: 12px; }
.raw { display: grid; grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); gap: 4px; font: 12px ui-monospace, monospace; }
.raw div { padding: 5px 8px; border-radius: 6px; background: #17222e; color: #a9bac9; box-shadow: inset 0 0 0 1px transparent; }
.raw .on { color: #3ecf8e; }
.raw .set { box-shadow: inset 0 0 0 1px #4a90d9; }
.raw .hot { background: #1d4a38; color: #fff; box-shadow: inset 0 0 0 2px #3ecf8e; }
.raw .hot small { color: #cfeee0; }
.raw .maker { display: block; font: 600 12px system-ui, sans-serif; color: #eef3f7; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.raw small { display: block; margin-top: 2px; font: 11px system-ui, sans-serif; color: #7f93a6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
