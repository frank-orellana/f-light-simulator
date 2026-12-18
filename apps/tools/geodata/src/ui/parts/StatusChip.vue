<script setup lang="ts">
// A place's one plain status (design/README.md, "Plain status, one chip").
import { computed } from 'vue';
import { t } from '../../i18n/index.ts';
import { store } from '../store.ts';
import type { PlaceStatus } from '../types.ts';

const props = defineProps<{ status: PlaceStatus; row?: { builderVersion: number | null; version: number | null; bundledVersion: number | null } }>();
const cls: Record<PlaceStatus, string> = { notBuilt: 'mute', oldBuilder: 'warn', newer: 'info', upToDate: 'ok', notReleased: 'mute' };
const tip = computed(() => {
  const r = props.row;
  switch (props.status) {
    case 'oldBuilder': return t.status.oldBuilderTip(r?.builderVersion ?? 0, store.builderVersion);
    case 'newer': return t.status.newerTip(r?.version ?? 0, r?.bundledVersion ?? 0);
    default: return t.status.tips[props.status];
  }
});
</script>

<template>
  <span class="chip" :class="cls[status]" :data-tip="tip">{{ t.status.names[status] }}</span>
</template>
