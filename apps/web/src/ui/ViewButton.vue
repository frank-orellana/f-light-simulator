<script setup lang="ts">
import { t } from '../i18n';
import { nextView, type View } from '../render/scene';

/** Cycles the camera view and names the current one. */
const view = defineModel<View>({ required: true });
</script>

<template>
  <button @click="view = nextView(view)">{{ t.view }}: {{ t.views[view] }}</button>
</template>
