<script setup lang="ts">
// In flight and in lessons: the quick buttons in the top left corner (menu, reset, view, time
// speed, fullscreen). Menu opens the selection screens, which pause the run (App); there is no
// Paused panel (docs/design/README.md, "In flight and the selection screens").
import { t } from '../i18n';
import { nextView, type View } from '../render/scene';
import { canFullscreen, canRotateScreen, fullscreen, rotateScreen, toggleFullscreen } from './fullscreen';
import { keyHints, keyLabel } from './keyHints';

const view = defineModel<View>('view', { required: true });
const speed = defineModel<number>('speed', { required: true });
const props = defineProps<{
  speeds: readonly number[];
  /** A drone's cockpit view is its FPV camera. */
  fpv?: boolean;
  /** The flown aircraft's views, in order. */
  views?: readonly View[];
  /** In a lesson: Reset restarts the lesson. */
  training?: boolean;
  /** In a race: Reset restarts the race. */
  race?: boolean;
  /** A lesson is showing where pause is: the Menu button pulses. */
  beckon?: boolean;
}>();
const emit = defineEmits<{ menu: []; reset: [] }>();

const viewName = (v: View) => t.views[props.fpv && v === 'cockpit' ? 'fpv' : v];
/**
 * Each view's icon (24 × 24 strokes): FPV and onboard a plane with view lines, cockpit a
 * gauge, chase a plane with a trail, ground the pilot's transmitter.
 */
const PLANE_VIEW = 'M12.6 10.8L5.8 20.6M2.8 15.1L9.8 14.9L12 21.5M3.4 19.8L6.6 19.4L7.4 22.6M12.6 10.8L12.7 3.8M12.6 10.8L19.1 8.3';
const ICONS = {
  fpv: PLANE_VIEW,
  onboard: PLANE_VIEW,
  cockpit: 'M3 17h18M4.5 17a7.5 7.5 0 0 1 15 0M12 17l3.6-5M12 9.5v1.5M6.6 11.6l1 1M17.4 11.6l-1 1M7 20.5h10',
  chase: 'M20 3.1L11.5 13.3M8.7 6.9L16.5 7.3L18.3 14.9M8.9 12.1L12.5 12.1L13.1 15.6M9.6 15.6L8 17.4M6.8 19L5.6 20.3',
  ground: 'M6 11h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM15.5 11V3M8.5 16.2a1.5 1.5 0 1 0 .01 0M15.5 16.2a1.5 1.5 0 1 0 .01 0',
};
const viewIcon = (v: View) => ICONS[props.fpv && v === 'cockpit' ? 'fpv' : v];
const nextSpeed = () => { speed.value = props.speeds[(props.speeds.indexOf(speed.value) + 1) % props.speeds.length]; };
const resetName = () => (props.training ? t.inGame.restartLesson : props.race ? t.inGame.restartRace : t.inGame.resetFlight);
</script>

<template>
  <nav class="qb" :aria-label="t.inGame.menu">
    <button :aria-label="t.inGame.menu" :class="{ beckon }" @click="emit('menu')">
      <span class="ic" aria-hidden="true">☰</span><span class="lbl">{{ t.inGame.menu }}</span>
      <kbd v-if="keyHints">{{ keyLabel('Escape') }}</kbd>
    </button>
    <button :aria-label="resetName()" @click="emit('reset')">
      <span class="ic" aria-hidden="true">↺</span><span class="lbl">{{ t.reset }}</span>
      <kbd v-if="keyHints">{{ keyLabel(keyHints.reset) }}</kbd>
    </button>
    <button :aria-label="t.inGame.viewNow(viewName(view))" @click="view = nextView(view, views)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="viewIcon(view)" /></svg>
      <kbd v-if="keyHints">{{ keyLabel(keyHints.view) }}</kbd>
    </button>
    <button :aria-label="t.inGame.speedNow(`${speed}×`)" :aria-pressed="speed > 1" @click="nextSpeed">
      <span class="speed">{{ speed }}×</span>
      <kbd v-if="keyHints">{{ keyLabel(keyHints.fastForward) }}</kbd>
    </button>
    <button v-if="canFullscreen" :aria-label="t.fullscreen" :aria-pressed="fullscreen" @click="toggleFullscreen">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></svg>
    </button>
    <button v-if="canRotateScreen" :aria-label="t.rotateScreen" @click="rotateScreen">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h9v13H3zM15 15h6v6h-6M14 3a7 7 0 0 1 7 7M18.4 8L21 10.4L23 7.6" /></svg>
    </button>
  </nav>
</template>

<style scoped>
button {
  font: inherit; color: inherit; cursor: pointer; border: 1px solid #2c3d4e; background: #17222e;
  border-radius: 10px; min-height: 44px; min-width: 0; padding: 0 14px;
}
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
button.beckon { border-color: #ffaa44; color: #ffaa44; animation: beckon 1s ease-in-out infinite; }
@keyframes beckon { 50% { box-shadow: 0 0 0 6px #ffaa4466; } }
kbd { margin-left: 0; }
.ic { font-size: 18px; line-height: 1; }

.qb {
  position: fixed; z-index: 4; display: flex; gap: 6px;
  top: max(12px, env(safe-area-inset-top)); left: max(12px, env(safe-area-inset-left));
  color: #eef3f7; font: 600 15px/1.2 system-ui, sans-serif;
}
.qb button {
  display: flex; align-items: center; gap: 7px; white-space: nowrap;
  background: rgb(13 20 28 / 0.78);
}
.qb button[aria-pressed="true"] { border-color: #ffd34d; color: #ffd34d; }
.speed { min-width: 22px; font-weight: 700; text-align: center; }
svg { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

/* Phones: icons only on the quick buttons, no key hints. */
@media ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  .qb { top: max(8px, env(safe-area-inset-top)); left: max(8px, env(safe-area-inset-left)); gap: 5px; font-size: 13px; }
  .qb button { min-height: 40px; min-width: 40px; padding: 0 10px; justify-content: center; }
  .qb .lbl, .qb kbd { display: none; }
}
@media (orientation: landscape) and (max-height: 340px) {
  .qb button { min-height: 34px; min-width: 34px; }
}
</style>
