<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n';
import { radioScreen } from '../live';

// A small screen mounted on top of the radio in the pilot's hands. The radio's body hangs
// below it, mostly off the bottom of the window and behind the on-screen sticks.
// The renderer draws the onboard camera into the .screen box, under this element, so
// nothing may paint behind the screen. Only one radio screen is drawn at a time.
const screen = ref<HTMLElement>();
onMounted(() => { radioScreen.value = screen.value!; });
onBeforeUnmount(() => {
  if (radioScreen.value === screen.value) radioScreen.value = null;
});
</script>

<template>
  <div class="radio">
    <div class="bezel">
      <div ref="screen" class="screen" role="img" :aria-label="t.views.onboard" />
    </div>
    <div class="mount" />
    <div class="body"><i class="switch left" /><i class="switch right" /></div>
  </div>
</template>

<style scoped>
/* Everything scales with --w, the screen's width. --peek: how much of the body shows under
   the screen; the rest continues down, off the window. In portrait the body is hidden
   behind the sticks, so the screen sits right above them. */
.radio {
  --w: min(200px, 22vw, 34vh);
  --peek: calc(var(--w) * 0.3);
  --body: #2c3037;
  display: flex; flex-direction: column; align-items: center;
  padding-bottom: var(--peek); position: relative;
}
@media (orientation: portrait) {
  .radio { --w: min(160px, 38vw, 20vh); --peek: 0px; }
}
/* The bezel is a border, not a background: the screen must stay see-through. */
.bezel { border: 4px solid #111316; border-radius: 6px; box-shadow: 0 2px 6px #0008; }
.screen { width: var(--w); aspect-ratio: 16 / 9; }
.mount { width: calc(var(--w) * 0.18); height: calc(var(--w) * 0.05); background: #1a1c20; }
.body {
  position: absolute; top: 100%; left: 50%; width: calc(var(--w) * 2.2); height: 100vh;
  transform: translate(-50%, calc(-1 * var(--peek)));
  background: linear-gradient(#3a3f47, var(--body) 6%, #1f2226 30%);
  clip-path: polygon(14% 0, 86% 0, 100% 25%, 100% 100%, 0 100%, 0 25%); /* sloped shoulders */
}
/* Toggle switches on the radio's shoulders. */
.switch {
  position: absolute; top: calc(var(--w) * 0.03); width: calc(var(--w) * 0.04); height: calc(var(--w) * 0.12);
  border-radius: 2px; background: #9aa1ab;
}
.switch.left { left: 18%; transform: rotate(-12deg); }
.switch.right { right: 18%; transform: rotate(12deg); }
</style>
