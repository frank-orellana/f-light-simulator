<script setup lang="ts">
// The strip along the bottom edge that asks or tells one small thing (App.vue says which): it slides up once, takes no
// focus by itself, and nothing waits for it. Over the start menu, the menu gets shorter by it, so it covers nothing.
import { onBeforeUnmount, ref, watch } from 'vue';
import type { StripTime } from './stripTime';
import { topWindow } from './windows';

defineProps<{
  /** What it is about, null: no strip. Another: this one slides away first. */
  about: string | null;
  /** The on-screen sticks are up: clear of them. */
  bySticks?: boolean;
  urgent?: boolean;
  /** It goes by itself: how long it has left. */
  time?: StripTime;
}>();
const root = ref<HTMLElement>();
/** It lies open to the player, who is not busy with it: its time counts (stripTime.ts). */
function counts() {
  const el = root.value;
  return !!el && !document.hidden && !topWindow() && getComputedStyle(el).pointerEvents !== 'none' // not while it slides
    && !el.contains(document.activeElement) && !(matchMedia('(hover: hover)').matches && el.matches(':hover'));
}
defineExpose({ root, counts });

// --strip-space: its height, also while it slides away (StartMenu.vue keeps clear of it).
const page = document.documentElement.style;
const size = new ResizeObserver(([{ target }]) => page.setProperty('--strip-space', `${(target as HTMLElement).offsetHeight}px`));
/** The menu gets its height back, but not under a finger: a button that moves between the press and its release is not pressed. */
let pressed = false, waits = false;
function gone() {
  size.disconnect();
  waits = pressed;
  if (!waits) page.removeProperty('--strip-space');
}
const press = () => { pressed = true; };
function release() {
  pressed = false;
  if (waits) setTimeout(() => { if (waits && !pressed) { waits = false; page.removeProperty('--strip-space'); } }); // after the click
}
addEventListener('pointerdown', press, true);
for (const end of ['pointerup', 'pointercancel']) addEventListener(end, release, true);
watch(root, (el) => { if (el) { waits = false; size.observe(el); } }, { flush: 'post' });
onBeforeUnmount(() => {
  removeEventListener('pointerdown', press, true);
  for (const end of ['pointerup', 'pointercancel']) removeEventListener(end, release, true);
  pressed = false;
  gone();
});
</script>

<template>
  <Transition name="strip" mode="out-in" @after-leave="gone">
    <section v-if="about" :key="about" ref="root" class="strip" :class="{ 'by-sticks': bySticks }">
      <i v-if="time" class="time" aria-hidden="true" :style="{ transform: `scaleX(${time.left.value / time.seconds.value})` }" />
      <div class="row">
        <p :role="urgent ? 'alert' : 'status'"><slot /></p>
        <span v-if="time" class="seconds" aria-hidden="true">{{ Math.ceil(time.left.value) }}</span>
        <div class="answers"><slot name="answers" /></div>
      </div>
    </section>
  </Transition>
</template>

<style scoped>
/* As high as the menu (StartMenu.vue) and after it on the page: over it, and under every window. */
.strip {
  position: fixed; inset: auto 0 0; z-index: 5; box-sizing: border-box; container-type: inline-size;
  padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  background: #111b25; border-top: 1px solid #2c3d4e; color: #a9bac9; font: 14px/1.35 Barlow, system-ui, sans-serif;
  /* It comes where Fly was a moment ago: no press counts until it is there, so nobody answers by accident. */
  animation: rise 0.3s 0.4s ease-out backwards, settle 0.9s;
}
.row { display: flex; align-items: center; justify-content: center; gap: 8px 24px; padding: 8px 16px; }
/* The time left: a bar that empties, or a number where nothing may move. */
.time { position: absolute; inset: -1px 0 auto; height: 3px; background: #6fd0ff; transform-origin: left; transition: transform 0.1s linear; }
.seconds { display: none; font-weight: 600; }
p { margin: 0; overflow-wrap: anywhere; }
p :slotted(b) { display: block; color: #eef3f7; font-size: 15px; }
/* All answers the same size and look: none is the easier one. */
.answers { flex: none; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 10px; }
.answers :slotted(button) {
  min-height: 44px; padding: 0 16px; font: inherit; font-weight: 600; line-height: 1.15; color: #eef3f7; cursor: pointer;
  background: #17222e; border: 1px solid #4d6780; border-radius: 10px;
}
.answers :slotted(button:hover) { background: #22303f; }
.answers :slotted(button:focus) { outline: 3px solid #6fd0ff; outline-offset: 2px; }
@keyframes rise { from { transform: translateY(100%); visibility: hidden; } }
@keyframes settle { from, 99% { pointer-events: none; } }
.strip-leave-active { transition: transform 0.3s ease-in; pointer-events: none; }
.strip-leave-to { transform: translateY(100%); }
/* A phone held sideways: the title runs on into the text. */
@media (orientation: landscape) and (max-height: 500px) {
  .strip { font-size: 13px; }
  .row { padding-block: 5px; }
  p :slotted(b) { display: inline; font-size: inherit; }
}
/* Too narrow for one row. */
@container (max-width: 640px) {
  .row { flex-direction: column; align-items: stretch; font-size: 13px; }
  .answers { gap: 8px; }
  .answers :slotted(button) { padding: 0 6px; }
}
/* Each stick is as wide as it is high: between them, or above them where they fill the width. */
.by-sticks { inset-inline: calc(var(--sticks-space, 0px) + 12px); padding-inline: 0; border: 1px solid #2c3d4e; border-bottom: 0; border-radius: 10px 10px 0 0; }
@media (orientation: portrait) {
  .by-sticks { inset: auto 0 calc(var(--sticks-space, 0px) + 8px); padding-bottom: 0; border-width: 1px 0; border-radius: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .strip { animation: settle 0.9s; }
  .strip-leave-active { transition: none; }
  .time { display: none; }
  .seconds { display: block; }
}
</style>
