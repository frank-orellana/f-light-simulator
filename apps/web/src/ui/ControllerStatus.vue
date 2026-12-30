<script setup lang="ts">
// A controller icon in the top right corner: green when a controller is connected and set
// up, red when connected but not set up yet, grey with none. Opens the settings.
import { computed } from 'vue';
import { t } from '../i18n';

const props = defineProps<{ connected: boolean; ready: boolean; name?: string; count?: number }>();
const emit = defineEmits<{ open: [] }>();

const state = computed(() => (!props.connected ? 'none' : props.ready ? 'ready' : 'unset'));
const label = computed(() => {
  const name = props.name || t.padStatus.unnamed;
  const base = { none: t.padStatus.none, ready: t.padStatus.ready(name), unset: t.padStatus.unset(name) }[state.value];
  return props.count && props.count > 1 ? t.padStatus.multiple(base, props.count) : base;
});
</script>

<template>
  <button :class="['pad', state]" data-covers :title="label" :aria-label="label" @click="emit('open')">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M7 7h10a5 5 0 0 1 4.9 6l-.8 4a2.5 2.5 0 0 1-4.3 1.2L14.5 16h-5l-2.3 2.2A2.5 2.5 0 0 1 2.9 17l-.8-4A5 5 0 0 1 7 7Z"
        fill="currentColor"
      />
      <path d="M7 10v4M5 12h4" stroke="#0008" stroke-width="1.6" stroke-linecap="round" />
      <circle cx="16" cy="11" r="1.1" fill="#0008" /><circle cx="18" cy="13.2" r="1.1" fill="#0008" />
    </svg>
    <span v-if="count && count > 0" class="count" :class="{ multi: count > 1 }" aria-hidden="true">{{ count }}</span>
  </button>
</template>

<style scoped>
.pad {
  position: fixed; z-index: 4;
  top: max(8px, env(safe-area-inset-top)); right: max(8px, env(safe-area-inset-right));
  width: 34px; height: 34px; padding: 5px; border: 0; border-radius: 8px;
  background: #0006; cursor: pointer;
}
svg { display: block; width: 100%; height: 100%; }
.count {
  position: absolute; bottom: 1px; right: 1px;
  min-width: 13px; height: 13px; padding: 0 3px; box-sizing: border-box;
  border-radius: 99px; border: 1px solid #ffffff30;
  background: #0d141ce6; color: #eef3f7;
  font: 700 9px/11px system-ui, sans-serif; text-align: center;
  pointer-events: none;
}
.count.multi { background: #ff8a3d; color: #1a0d02; border-color: #0d141c; }
.ready { color: #4cd964; }
.unset { color: #ff5a4f; }
.none { color: #8a929c; }
</style>
