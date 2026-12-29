<script setup lang="ts">
// The season forest trees are shown in, for the catalogue and the model editor.
import { SEASONS } from './forestTrees';
import { t } from './i18n';
import { season } from './lastLooked';
</script>

<template>
  <select v-model="season" :title="t.catalogue.seasonTip" :aria-label="t.catalogue.seasonTip">
    <option v-for="s in SEASONS" :key="s" :value="s">{{ t.catalogue.seasons[s] }}</option>
  </select>
</template>
