<script setup lang="ts">
// In flight and in lessons: the quick buttons in the top left corner (menu, reset, view, time
// speed, fullscreen) and the Paused panel the menu button opens, with its Leave flight (Exit
// lesson) confirmation. The game pauses while `open`.
import { computed, nextTick, ref, watch } from 'vue';
import type { AssistLevel } from '@f-light/core/assist';
import { t } from '../i18n';
import { VIEWS, nextView, type View } from '../render/scene';
import { canFullscreen, fullscreen, toggleFullscreen } from './fullscreen';
import { keyHints, keyLabel } from './keyHints';

const open = defineModel<boolean>('open', { required: true });
const view = defineModel<View>('view', { required: true });
const speed = defineModel<number>('speed', { required: true });
/** The Leave flight (Exit lesson) confirmation is up. */
const leaving = defineModel<boolean>('leaving', { default: false });
const props = defineProps<{
  speeds: readonly number[];
  /** A drone's cockpit view is its FPV camera. */
  fpv?: boolean;
  /** In a lesson: the menu restarts and exits the lesson; the lesson sets the flight mode. */
  training?: boolean;
  /** In a race: the menu restarts and exits the race (Reset restarts it too). */
  race?: boolean;
  /** The flight modes (assist levels), the one flown, and whether a controller switch picks them too. */
  levels: readonly AssistLevel[];
  level: AssistLevel;
  switchBound?: boolean;
  /** The aircraft has a setup screen. */
  canSetup?: boolean;
  /** Another screen (Settings, Aircraft setup) is open over the paused game. */
  hiddenPanel?: boolean;
}>();
const emit = defineEmits<{
  reset: []; restartLesson: []; setup: []; settings: []; changeFlight: []; leave: []; level: [level: AssistLevel];
}>();

/** What this flight is called in the menu, and its restart and leave rows. */
const words = computed(() => (props.training
  ? { group: t.inGame.lesson, leave: t.inGame.exitLesson, leaveSub: t.inGame.exitLessonSub, title: t.inGame.exitLessonTitle, text: t.inGame.exitLessonText }
  : props.race
    ? { group: t.inGame.race, leave: t.inGame.exitRace, leaveSub: t.inGame.exitRaceSub, title: t.inGame.exitRaceTitle, text: t.inGame.exitRaceText }
    : { group: t.inGame.flight, leave: t.inGame.leaveFlight, leaveSub: t.inGame.leaveFlightSub, title: t.inGame.leaveFlightTitle, text: t.inGame.leaveFlightText }));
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

const resume = ref<HTMLButtonElement>();
const stay = ref<HTMLButtonElement>();
watch(open, async (on) => {
  if (!on) return;
  await nextTick();
  resume.value?.focus();
});
watch(leaving, async (on) => {
  await nextTick();
  (on ? stay : resume).value?.focus();
});
function leave() {
  leaving.value = false;
  open.value = false;
  emit('leave');
}

/** Actions that go back to flying close the menu; Setup and Settings open over it. */
function then(action: () => void) {
  action();
  open.value = false;
}
</script>

<template>
  <nav class="qb" :aria-label="t.inGame.menu">
    <button :aria-label="t.inGame.menu" :aria-expanded="open" @click="open = !open">
      <span class="ic" aria-hidden="true">☰</span><span class="lbl">{{ t.inGame.menu }}</span>
      <kbd v-if="keyHints">{{ keyLabel('Escape') }}</kbd>
    </button>
    <button :aria-label="race ? t.inGame.restartRace : t.inGame.resetFlight" @click="emit('reset')">
      <span class="ic" aria-hidden="true">↺</span><span class="lbl">{{ t.reset }}</span>
      <kbd v-if="keyHints">{{ keyLabel(keyHints.reset) }}</kbd>
    </button>
    <button :aria-label="t.inGame.viewNow(viewName(view))" @click="view = nextView(view)">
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
  </nav>

  <div v-if="open && !leaving && !hiddenPanel" class="veil" @click.self="open = false">
    <div class="pp" role="dialog" aria-modal="true" aria-labelledby="paused-title">
      <div class="ph">
        <h2 id="paused-title">{{ t.inGame.paused }}</h2>
        <button ref="resume" class="primary" @click="open = false">
          {{ t.inGame.resume }}<kbd v-if="keyHints">{{ keyLabel('Escape') }}</kbd>
        </button>
      </div>
      <div class="pb">
        <section class="grp">
          <h3>{{ words.group }}</h3>
          <div v-if="!training" class="segrow">
            <b><span>{{ t.inGame.flightMode }}</span><kbd v-if="keyHints">{{ keyLabel(keyHints.flightMode) }}</kbd></b>
            <span v-if="switchBound" class="sn">{{ t.inGame.modeSwitchNote }}</span>
            <div class="seg" role="group" :aria-label="t.inGame.flightMode">
              <button v-for="l in levels" :key="l" :aria-pressed="l === level" @click="emit('level', l)">{{ t.assists[l].name }}</button>
            </div>
          </div>
          <button v-if="training" class="row" @click="then(() => emit('restartLesson'))">
            <span class="ic" aria-hidden="true">↺</span>
            <span class="rl"><b>{{ t.inGame.restartLesson }}</b><span>{{ t.inGame.restartLessonSub }}</span></span>
          </button>
          <button v-else class="row" @click="then(() => emit('reset'))">
            <span class="ic" aria-hidden="true">↺</span>
            <span class="rl">
              <b>{{ race ? t.inGame.restartRace : t.inGame.resetFlight }}</b>
              <span>{{ race ? t.inGame.restartRaceSub : t.inGame.resetFlightSub }}</span>
            </span>
            <kbd v-if="keyHints">{{ keyLabel(keyHints.reset) }}</kbd>
          </button>
          <div class="segrow">
            <b><span>{{ t.view }}</span><kbd v-if="keyHints">{{ keyLabel(keyHints.view) }}</kbd></b>
            <div class="seg" role="group" :aria-label="t.view">
              <button v-for="v in VIEWS" :key="v" :aria-pressed="v === view" @click="view = v">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="viewIcon(v)" /></svg><span>{{ viewName(v) }}</span>
              </button>
            </div>
          </div>
          <div class="segrow">
            <b><span>{{ t.inGame.speed }}</span><kbd v-if="keyHints">{{ keyLabel(keyHints.fastForward) }}</kbd></b>
            <div class="seg" role="group" :aria-label="t.inGame.speed">
              <button v-for="s in speeds" :key="s" :aria-pressed="s === speed" @click="speed = s">{{ s }}×</button>
            </div>
          </div>
          <button v-if="canFullscreen" class="row" :aria-pressed="fullscreen" @click="toggleFullscreen">
            <span class="ic" aria-hidden="true">⛶</span>
            <span class="rl"><b>{{ t.fullscreen }}</b></span>
          </button>
        </section>
        <section class="grp">
          <h3>{{ t.inGame.aircraftAndSettings }}</h3>
          <button v-if="canSetup" class="row" @click="emit('setup')">
            <span class="ic" aria-hidden="true">⚙︎</span>
            <span class="rl"><b>{{ t.inGame.setup }}</b><span>{{ t.inGame.setupSub }}</span></span>
          </button>
          <button class="row" @click="emit('settings')">
            <span class="ic" aria-hidden="true">☰</span>
            <span class="rl"><b>{{ t.settings }}</b><span>{{ t.inGame.settingsSub }}</span></span>
          </button>
          <button v-if="!training" class="row" @click="then(() => emit('changeFlight'))">
            <span class="ic" aria-hidden="true">✈︎</span>
            <span class="rl"><b>{{ t.inGame.changeFlight }}</b><span>{{ t.inGame.changeFlightSub }}</span></span>
          </button>
          <button class="row danger" @click="leaving = true">
            <span class="ic" aria-hidden="true">✕</span>
            <span class="rl">
              <b>{{ words.leave }}</b>
              <span>{{ words.leaveSub }}</span>
            </span>
          </button>
        </section>
      </div>
    </div>
  </div>

  <div v-if="open && leaving" class="veil confirm" @click.self="leaving = false">
    <div class="pp" role="alertdialog" aria-modal="true" aria-labelledby="leave-title" aria-describedby="leave-text">
      <h2 id="leave-title">{{ words.title }}</h2>
      <p id="leave-text">{{ words.text }}</p>
      <div class="choices">
        <button class="go" @click="leave">{{ words.leave }}</button>
        <button ref="stay" class="primary" @click="leaving = false">{{ t.inGame.stay }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
button {
  font: inherit; color: inherit; cursor: pointer; border: 1px solid #2c3d4e; background: #17222e;
  border-radius: 10px; min-height: 44px; min-width: 0; padding: 0 14px;
}
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
kbd { margin-left: 0; }
.ic { font-size: 18px; line-height: 1; }

.qb {
  position: fixed; z-index: 4; display: flex; gap: 6px;
  top: max(12px, env(safe-area-inset-top)); left: max(12px, env(safe-area-inset-left));
  color: #eef3f7; font: 600 15px/1.2 system-ui, sans-serif;
}
.qb button {
  display: flex; align-items: center; gap: 7px; white-space: nowrap;
  background: rgb(13 20 28 / 0.78); backdrop-filter: blur(6px);
}
.qb button[aria-pressed="true"] { border-color: #ffd34d; color: #ffd34d; }
.speed { min-width: 22px; font-weight: 700; text-align: center; }
svg { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

.veil {
  position: fixed; inset: 0; z-index: 8; display: flex; padding: 12px; box-sizing: border-box; overflow: auto;
  background: rgb(5 9 13 / 0.62); color: #eef3f7; font: 15px/1.3 system-ui, sans-serif;
}
.pp {
  margin: auto; width: min(760px, 100%); max-height: 100%; box-sizing: border-box; display: flex; flex-direction: column;
  border-radius: 16px; border: 1px solid #2c3d4e; background: #0f1923;
}
.ph { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid #223140; }
.ph h2 { flex: 1; margin: 0; font-size: 28px; }
.primary { display: flex; align-items: center; gap: 8px; padding: 0 22px; background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; font-weight: 700; }
.pb {
  flex: 1; min-height: 0; overflow: auto; display: grid; grid-template-columns: 1fr 1fr; gap: 0 20px;
  padding: 12px 16px 16px; align-content: start;
}
.grp { display: flex; flex-direction: column; gap: 8px; }
.grp h3 { margin: 6px 0 0; font-size: 16px; color: #6fd0ff; }
.row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 52px; text-align: left; }
.row[aria-pressed="true"] { border-color: #6fd0ff; }
.rl { flex: 1; min-width: 0; }
.rl b { display: block; font-weight: 600; }
.rl span { display: block; font-size: 12px; color: #a9bac9; }
.segrow { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border-radius: 12px; background: #17222e; border: 1px solid #2c3d4e; }
.sn { font-size: 12px; color: #a9bac9; }
.danger { border-color: #7a3a3a; color: #ffb0b0; }
.confirm { align-items: center !important; }
.confirm .pp { width: min(440px, 100%); padding: 18px; gap: 10px; margin: auto !important; animation: none; }
.confirm h2 { margin: 0; font-size: 28px; }
.confirm p { margin: 0; color: #c3d0db; line-height: 1.4; }
.choices { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.choices button { flex: 1 1 140px; justify-content: center; }
.go { background: #ff6b6b; border-color: #ff6b6b; color: #2a0707; font-weight: 700; }
.segrow > b { display: flex; justify-content: space-between; font-weight: 600; font-size: 14px; }
.seg { display: flex; flex-wrap: wrap; gap: 6px; }
.seg button { flex: 1 0 auto; min-height: 40px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 6px; }
.seg button[aria-pressed="true"] { background: #eef3f7; border-color: #eef3f7; color: #0d141c; }

@media (max-width: 640px) { .pb { grid-template-columns: 1fr; } }
/* Portrait: the panel slides up from the bottom. */
@media (orientation: portrait) {
  .pb { grid-template-columns: 1fr; }
  .veil { align-items: flex-end; }
  .pp { margin-bottom: 0; animation: up 0.2s ease-out; }
}
@keyframes up { from { transform: translateY(40px); opacity: 0; } }
/* Phones: icons only on the quick buttons, a short view name, no key hints. */
@media ((orientation: portrait) and (max-width: 500px)) or ((orientation: landscape) and (max-height: 500px)) {
  .qb { top: max(8px, env(safe-area-inset-top)); left: max(8px, env(safe-area-inset-left)); gap: 5px; font-size: 13px; }
  .qb button { min-height: 40px; min-width: 40px; padding: 0 10px; justify-content: center; }
  .qb .lbl, .qb kbd { display: none; }
  .veil { padding: 8px; font-size: 13px; }
  .ph { padding: 8px 10px; }
  .pb { padding: 6px 10px 10px; gap: 0 12px; }
  .row { min-height: 44px; padding: 0 10px; }
  .seg button { min-height: 34px; }
  .segrow { padding: 6px 8px; }
}
@media (orientation: landscape) and (max-height: 340px) {
  .qb button { min-height: 34px; min-width: 34px; }
  .row { min-height: 36px; }
  .rl span { display: none; }
  .seg button { min-height: 30px; }
  .ph { padding: 5px 10px; }
  .ph h2 { font-size: 20px; }
  .ph button { min-height: 34px; }
  .grp { gap: 5px; }
}
@media (prefers-reduced-motion: reduce) { .pp { animation: none; } }
</style>
