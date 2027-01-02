<script setup lang="ts">
// In flight and in lessons: the quick buttons in the top left corner (menu, reset, view, time
// speed, fullscreen). Menu opens the selection screens, which pause the run (App); there is no
// Paused panel (docs/design/README.md, "In flight and the selection screens").
import type { AssistLevel } from '@f-light/core/assist';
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
  /** In a mission: Reset restarts the mission. */
  mission?: boolean;
  /** A lesson says where pause is: these words under the Menu button, which pulses. */
  pauseNote?: string;
  /** Current flight assist mode; shown as a quick cycle button outside lessons when not controlled by a switch. */
  assist?: AssistLevel;
  assistBySwitch?: boolean;
}>();
const emit = defineEmits<{ menu: []; reset: []; cycleAssist: [] }>();

const viewName = (v: View) => t.views[props.fpv && v === 'cockpit' ? 'fpv' : v];
/**
 * Each view's icon (24 × 24 strokes): FPV crosshair brackets, cockpit yoke, chase airplane from
 * behind, ground RC transmitter with screen, onboard a plane with view lines.
 */
const ICONS = {
  fpv: 'M8.5 5.5h-2v13h2M6.5 12H8M15.5 5.5h2v13h-2M17.5 12H16M12 9v6M9.5 12h5',
  cockpit: 'M6.2 6.2C4.4 9 4.4 14.5 8 15.2h8c3.6-.7 3.6-6.2 1.8-9M12 15.2V20M9.5 11.5h5',
  onboard: 'M12.6 10.8L5.8 20.6M2.8 15.1L9.8 14.9L12 21.5M3.4 19.8L6.6 19.4L7.4 22.6M12.6 10.8L12.7 3.8M12.6 10.8L19.1 8.3',
  chase: 'M14.2 15a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 1 1 4.4 0M12 12.8V5.5M8.8 10.2h6.4M9.8 15L3.2 13.4M14.2 15l6.6-1.6',
  ground: 'M8.5 3.5h7a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1zM12 9.5v2M6.5 11.5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM9.5 16a1.2 1.2 0 1 0-2.4 0 1.2 1.2 0 1 0 2.4 0M16.9 16a1.2 1.2 0 1 0-2.4 0 1.2 1.2 0 1 0 2.4 0M11.2 16h1.6',
};
const viewIcon = (v: View) => ICONS[props.fpv && v === 'cockpit' ? 'fpv' : v];
const nextSpeed = () => { speed.value = props.speeds[(props.speeds.indexOf(speed.value) + 1) % props.speeds.length]; };
const resetName = () => (props.training ? t.inGame.restartLesson : props.race ? t.inGame.restartRace : props.mission ? t.inGame.restartMission : t.inGame.resetFlight);
</script>

<template>
  <nav class="qb" data-covers :aria-label="t.inGame.menu">
    <div class="menu-at">
      <button :aria-label="t.inGame.menu" :class="{ beckon: pauseNote }" @click="emit('menu')">
        <span class="ic" aria-hidden="true">☰</span><span class="lbl">{{ t.inGame.menu }}</span>
        <kbd v-if="keyHints">{{ keyLabel('Escape') }}</kbd>
      </button>
      <Transition name="note"><div v-if="pauseNote" class="note"><p role="status">{{ pauseNote }}</p></div></Transition>
    </div>
    <button :aria-label="resetName()" @click="emit('reset')">
      <span class="ic" aria-hidden="true">↺</span><span class="lbl">{{ t.reset }}</span>
      <kbd v-if="keyHints">{{ keyLabel(keyHints.reset) }}</kbd>
    </button>
    <button :aria-label="t.inGame.viewNow(viewName(view))" @click="view = nextView(view, views)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="viewIcon(view)" /></svg>
      <kbd v-if="keyHints">{{ keyLabel(keyHints.view) }}</kbd>
    </button>
    <button
      v-if="assist && !training && !assistBySwitch"
      :aria-label="t.inGame.modeNow(t.assists[assist].name)"
      @click="emit('cycleAssist')"
    >
      <span class="mode">{{ t.assists[assist].name }}</span>
      <kbd v-if="keyHints">{{ keyLabel(keyHints.flightMode) }}</kbd>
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

<style scoped src="./fingers.css"></style>
<style scoped>
button {
  font: inherit; color: inherit; cursor: pointer; border: 1px solid #2c3d4e; background: #17222e;
  border-radius: 10px; min-height: 44px; min-width: 0; padding: 0 14px;
}
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
button.beckon { border-color: #ffaa44; color: #ffaa44; animation: beckon 1s ease-in-out infinite; }
@keyframes beckon { 50% { box-shadow: 0 0 0 6px #ffaa4466; } }
/* Hung from the button, its arrow at the button's middle: wherever the button is, so is the note. */
.menu-at { position: relative; display: flex; }
.note { position: absolute; inset: calc(100% + 11px) 0 auto; pointer-events: none; }
.note p { width: max-content; margin: 0; padding: 7px 12px; border-radius: 10px; background: #ffaa44; color: #14100a; font-weight: 700; }
.note::before {
  content: ''; position: absolute; left: 50%; bottom: 100%; margin-left: -8px;
  border: 8px solid transparent; border-top: 0; border-bottom-color: #ffaa44;
}
.note-enter-active, .note-leave-active { transition: opacity 400ms ease; }
.note-enter-from, .note-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { button.beckon { animation: none; } }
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
.mode { font-weight: 700; }
svg { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

/* Phones: icons only on the quick buttons, no key hints. */
@media ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  .qb { top: max(8px, env(safe-area-inset-top)); left: max(8px, env(safe-area-inset-left)); gap: 5px; font-size: 13px; }
  .qb button { min-height: 40px; min-width: 40px; padding: 0 10px; justify-content: center; }
  .qb .lbl, .qb kbd { display: none; }
}
/* The narrowest phones: room for "?" beside them, also with the longest flight mode's name. */
@media (orientation: portrait) and (max-width: 380px) {
  .qb { gap: 4px; }
  .qb button { padding: 0 3px; }
  .mode { font-size: 12px; }
}
@media (orientation: landscape) and (max-height: 340px) {
  .qb button { min-height: 34px; min-width: 34px; }
}
</style>
