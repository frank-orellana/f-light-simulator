<script setup lang="ts">
import { t } from '../i18n';
import { nextView, type View } from '../render/scene';
import { keyHints, keyLabel } from './keyHints';

/** Cycles the camera view and names the current one; fpv: a drone's cockpit, its camera. */
const view = defineModel<View>({ required: true });
defineProps<{ fpv?: boolean; views?: readonly View[] }>();
</script>

<template>
  <button @click="view = nextView(view, views)">
    {{ t.view }}: {{ t.views[fpv && view === 'cockpit' ? 'fpv' : view] }}<kbd v-if="keyHints">{{ keyLabel(keyHints.view) }}</kbd>
  </button>
</template>
