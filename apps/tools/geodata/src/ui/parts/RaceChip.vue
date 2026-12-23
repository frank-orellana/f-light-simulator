<script setup lang="ts">
// A race's state: a draft, released, or released with changes still waiting (the builder's own words).
import { computed } from 'vue';
import { t } from '../../i18n/index.ts';
import type { Track } from '../types.ts';

const props = defineProps<{ track: Pick<Track, 'draft' | 'released' | 'stale'> }>();
const state = computed(() => (props.track.stale ? 'conflict' : !props.track.draft ? 'released' : props.track.released ? 'changes' : 'draft'));
const cls = { conflict: 'err', released: 'ok', changes: 'info', draft: 'mute' };
</script>

<template>
  <small class="chip" :class="cls[state]" :data-tip="t.releases.raceTips[state]">{{ state === 'conflict' ? t.releases.conflict : t.releases.raceState[state] }}</small>
</template>
