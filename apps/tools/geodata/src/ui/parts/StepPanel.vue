<script setup lang="ts">
// A step's panel: its content, then a footer with the way back and, bottom right, the one primary
// button (by default the next step; a step puts its own action in the "primary" slot).
import { t } from '../../i18n/index.ts';
import { go, route, STEPS, type Step } from '../util.ts';

const props = defineProps<{ step: Step }>();
const i = STEPS.indexOf(props.step);
const prev = STEPS[i - 1];
const next = STEPS[i + 1];
const slug = () => (route.r.page === 'place' ? route.r.slug : '');
</script>

<template>
  <div class="panel">
    <div class="scroll"><slot /></div>
    <div class="foot">
      <slot name="left">
        <button v-if="prev" class="btn ghost" @click="go({ page: 'place', slug: slug(), step: prev })">← {{ t.steps.names[prev] }}</button>
      </slot>
      <span class="sp"></span>
      <slot name="primary">
        <button v-if="next" class="btn pri" @click="go({ page: 'place', slug: slug(), step: next })">{{ t.steps.next(t.steps.names[next]) }} →</button>
      </slot>
    </div>
  </div>
</template>
