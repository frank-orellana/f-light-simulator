<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../i18n';
import { isHeadset, isIosBrowser } from '../platform/device';
import { canFullscreen, fullscreen, toggleFullscreen } from './fullscreen';

/**
 * The welcome message at start, till the player turns it off: what the game is best played
 * with, and a way to calibrate or set up a controller. With no controller it moves on to the
 * menu by itself after a few seconds, unless the player starts reading (taps or types in it).
 * controllers: every connected controller (by Gamepad.index), its name and whether it is set
 * up. touch: a phone or tablet, where full screen and the on-screen sticks are offered.
 * firstVisit: never played here, so it stays long enough to read.
 */
const props = defineProps<{ controllers: { index: number; name: string; ready: boolean }[]; touch: boolean; firstVisit: boolean }>();
/** never: "Don't show this again" was ticked. calibrate: index, the controller to set up
 *  (none connected: the setup waits for one). */
const emit = defineEmits<{ done: [never: boolean]; calibrate: [never: boolean, index?: number]; setup: [never: boolean] }>();

const SECONDS = props.firstVisit ? 10 : 3;
const left = ref(SECONDS);
const held = ref(false);
const never = ref(false);
const counting = computed(() => !props.controllers.length && !held.value);
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  // By the clock, not by ticks: the game loads meanwhile and holds some of them back.
  let last = performance.now();
  let rest = SECONDS;
  timer = setInterval(() => {
    const now = performance.now();
    if (counting.value) rest -= (now - last) / 1000;
    last = now;
    left.value = Math.ceil(rest);
    if (rest <= 0) emit('done', never.value);
  }, 250);
});
onBeforeUnmount(() => clearInterval(timer));
const hold = () => { held.value = true; };

const fullscreenOffered = computed(() => props.touch && canFullscreen && !fullscreen.value);
/** Words of their own: a headset's remotes don't fly outside VR; an iPhone plays full screen
 *  only from the Home Screen. */
const platformNote = isHeadset() ? t.welcome.headsetNote : isIosBrowser() ? t.welcome.iosNote : '';
function fullscreenAndGo() {
  toggleFullscreen();
  emit('done', never.value);
}

/** Round the wheel in turn: what the game can be played with. */
const KINDS = ['gamepad', 'radio', 'yoke', 'stick'] as const;
</script>

<template>
  <div class="welcome">
    <!-- Big screens: aircraft outlines fly in and out at the corners. -->
    <div class="sky" aria-hidden="true">
      <svg class="fly jet bl" viewBox="0 0 100 100" style="animation-delay: 0s"><path d="M47 16Q50 9 53 16L55 34H92V44L55 46L53 72L66 76V83H34V76L47 72L45 46L8 44V34H45Z" /><path d="M42 12h16" /></svg>
      <svg class="fly jet br" viewBox="0 0 100 100" style="animation-delay: 5s"><path d="M50 4L55 26L57 42L88 64V70L58 64L57 76L70 86V91L54 87H46L30 91V86L43 76L42 64L12 70V64L43 42L45 26Z" /><path d="M50 22v14" /></svg>
      <svg class="fly rotor bl" viewBox="0 0 100 100" style="animation-delay: 10s"><path d="M8 42L14 40L20 52H46L54 42H64L70 48H78Q90 52 94 62Q88 68 78 68H52L44 62L20 58L10 58Z" /><path d="M64 48v7h16M42 64h18v6H42ZM54 42v-8M12 30h86M12 40v-14M5 33h14M76 68l4 10M50 70l-4 8M42 78h42" /></svg>
      <svg class="fly rotor br" viewBox="0 0 100 100" style="animation-delay: 15s"><circle cx="26" cy="26" r="20" /><circle cx="74" cy="26" r="20" /><circle cx="26" cy="74" r="20" /><circle cx="74" cy="74" r="20" /><path d="M40 40H60V60H40ZM30 30L40 40M70 30L60 40M30 70L40 60M70 70L60 60M17 26h18M65 26h18M17 74h18M65 74h18" /><circle cx="50" cy="45" r="4" /></svg>
      <svg class="fly rotor bl" viewBox="0 0 100 100" style="animation-delay: 20s"><path d="M42 32H58V70H42ZM42 40L22 24M58 40L78 24M42 62L22 78M58 62L78 78M45 32V24H55V32" /><circle cx="20" cy="22" r="17" stroke-dasharray="22 8" /><circle cx="80" cy="22" r="17" stroke-dasharray="22 8" /><circle cx="20" cy="80" r="17" stroke-dasharray="22 8" /><circle cx="80" cy="80" r="17" stroke-dasharray="22 8" /></svg>
    </div>

    <div class="wrap">
      <div class="hero" aria-hidden="true">
        <div class="orbit" />
        <div v-for="(kind, i) in KINDS" :key="kind" class="item" :class="`i${i}`">
          <svg width="52" height="40" viewBox="0 0 52 40" fill="none" stroke="#6fd0ff" stroke-width="1.5">
            <template v-if="kind === 'gamepad'">
              <path d="M14 11H38C47 11 50 33 44 33C39 33 37 26 33 26H19C15 26 13 33 8 33C2 33 5 11 14 11Z" />
              <path d="M14 16v8M10 20h8" /><circle cx="36" cy="18" r="1.5" /><circle cx="40" cy="22" r="1.5" />
            </template>
            <template v-else-if="kind === 'radio'">
              <rect x="8" y="12" width="36" height="25" rx="5" /><path d="M26 12V2M20 31h12" />
              <circle cx="17" cy="22" r="5" /><circle cx="35" cy="22" r="5" /><path d="M17 22v-3M35 22v-3" />
            </template>
            <path v-else-if="kind === 'yoke'" d="M10 6C3 12 4 26 14 28H38C48 26 49 12 42 6M10 6h6M42 6h-6M20 28v-6h12v6M26 28v10" />
            <template v-else>
              <path d="M22 28L21 8C21 1 33 1 32 8L30 28M24 8h5" /><rect x="10" y="28" width="32" height="9" rx="3" />
            </template>
          </svg>
          <span>{{ t.welcome.kinds[kind] }}</span>
        </div>
      </div>

      <div class="card" role="dialog" aria-labelledby="welcome-title" @pointerdown="hold" @keydown="hold">
        <div class="head">
          <h1 id="welcome-title">{{ touch ? t.welcome.headlineTouch : t.welcome.headline }}</h1>
          <p class="works">{{ t.welcome.works }}</p>
        </div>
        <div class="body">
          <template v-if="controllers.length">
            <!-- One per connected controller. Green once set up; orange, with setting up as the
                 main action, until then. -->
            <div v-for="c in controllers" :key="c.index" class="pad">
              <p role="status" :class="c.ready ? 'ok' : 'todo'">{{ c.ready ? '✓' : '!' }} {{ c.ready ? t.welcome.ready(c.name) : t.welcome.connected(c.name) }}</p>
              <button :class="{ primary: !c.ready }" @click="emit('calibrate', never, c.index)">{{ c.ready ? t.welcome.checkSetup : t.welcome.setUp }}</button>
            </div>
          </template>
          <template v-else>
            <p>{{ t.welcome.pressToShow }}</p>
            <p>{{ touch ? t.welcome.noControllerTouch : t.welcome.noControllerKeys }}</p>
            <button @click="emit('calibrate', never)">{{ t.welcome.setUp }}</button>
          </template>
          <p v-if="platformNote" class="note">{{ platformNote }}</p>
          <p><a href="#" @click.prevent="emit('setup', never)">{{ t.welcome.setup }}</a></p>
          <div class="actions">
            <button v-if="fullscreenOffered" class="primary" @click="fullscreenAndGo">{{ t.welcome.fullscreenContinue }}</button>
            <button class="continue" @click="emit('done', never)">
              {{ counting ? t.welcome.continueIn(left) : t.welcome.continue }}
              <span v-if="counting" class="progress" aria-hidden="true" :style="{ width: `${(left / SECONDS) * 100}%` }" />
            </button>
          </div>
          <label><input v-model="never" type="checkbox"> {{ t.welcome.dontShow }}</label>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.welcome {
  position: fixed; inset: 0; z-index: 6; container-type: size; overflow: hidden;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  background: #0d141c; color: #eef3f7; font: 15px/1.4 Barlow, system-ui, sans-serif;
}
.wrap {
  position: relative; z-index: 1; height: 100%; overflow: auto; box-sizing: border-box; padding: 16px;
  display: flex; flex-direction: column; align-items: center;
}
h1 { margin: 0; font: 700 34px/1.1 'Barlow Condensed', Barlow, sans-serif; text-wrap: balance; }
p { margin: 0; font-size: 15px; color: #a9bac9; }
a { color: #6fd0ff; }
a:hover { color: #a8e2ff; }
button {
  position: relative; overflow: hidden; min-height: 48px; padding: 0 18px; cursor: pointer;
  font: 600 16px Barlow, sans-serif; color: #eef3f7; border: 1px solid #2c3d4e; background: #17222e; border-radius: 10px;
}
.primary { background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; }
.progress { position: absolute; left: 0; bottom: 0; height: 3px; background: #6fd0ff; transition: width 1s linear; }
label { display: flex; align-items: center; gap: 8px; min-height: 32px; font-size: 14px; color: #a9bac9; }

/* The wheel of controllers: one at a time in front, the others going round behind. */
.hero { position: relative; flex: 1 0 190px; width: 100%; max-width: 900px; container-type: size; pointer-events: none; overflow: hidden; }
.orbit {
  position: absolute; left: 14%; right: 14%; top: 34%; height: 30%; border-radius: 50%;
  border: 2px solid #6fd0ff47; box-shadow: 0 0 40px #6fd0ff26, inset 0 0 40px #6fd0ff1a;
}
.item {
  position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
  animation: wheel 14s linear infinite; will-change: transform, opacity;
}
.item svg { width: auto; height: min(46cqh, 26cqw, 150px); filter: drop-shadow(0 0 8px #6fd0ff99); }
.item span { font: 700 18px 'Barlow Condensed', sans-serif; }
.i1 { animation-delay: -10.5s; }
.i2 { animation-delay: -7s; }
.i3 { animation-delay: -3.5s; }
@keyframes wheel {
  0%, 14% { transform: translate(0, 14%) scale(1.2); opacity: 1; z-index: 19; }
  16.75% { transform: translate(13.8%, 12.9%) scale(1.17); opacity: 0.93; z-index: 18; }
  19.5% { transform: translate(25.5%, 9.6%) scale(1.08); opacity: 0.75; z-index: 16; }
  22.25% { transform: translate(33.3%, 4.7%) scale(0.94); opacity: 0.5; z-index: 13; }
  25%, 39% { transform: translate(36%, -1%) scale(0.78); opacity: 0.26; z-index: 10; }
  41.75% { transform: translate(33.3%, -6.7%) scale(0.62); opacity: 0.08; z-index: 6; }
  44.5% { transform: translate(25.5%, -11.6%) scale(0.48); opacity: 0; z-index: 3; }
  47.25% { transform: translate(13.8%, -14.9%) scale(0.39); opacity: 0; z-index: 1; }
  50%, 64% { transform: translate(0, -16%) scale(0.36); opacity: 0; z-index: 1; }
  66.75% { transform: translate(-13.8%, -14.9%) scale(0.39); opacity: 0; z-index: 1; }
  69.5% { transform: translate(-25.5%, -11.6%) scale(0.48); opacity: 0; z-index: 3; }
  72.25% { transform: translate(-33.3%, -6.7%) scale(0.62); opacity: 0.08; z-index: 6; }
  75%, 89% { transform: translate(-36%, -1%) scale(0.78); opacity: 0.26; z-index: 9; }
  91.75% { transform: translate(-33.3%, 4.7%) scale(0.94); opacity: 0.5; z-index: 13; }
  94.5% { transform: translate(-25.5%, 9.6%) scale(1.08); opacity: 0.75; z-index: 16; }
  97.25% { transform: translate(-13.8%, 12.9%) scale(1.17); opacity: 0.93; z-index: 18; }
  100% { transform: translate(0, 14%) scale(1.2); opacity: 1; z-index: 19; }
}

.card {
  flex: none; width: 100%; max-width: 640px; box-sizing: border-box; display: grid; gap: 18px; padding: 28px;
  background: #111b25; border: 1px solid #223140; border-radius: 16px;
}
.head { display: grid; gap: 6px; }
.works { color: #6fd0ff; font-weight: 600; }
.note { font-size: 13px; color: #ffcf7a; }
.body { display: grid; gap: 10px; align-content: center; }
.pad { display: grid; gap: 6px; }
.ok { color: #8be3a1; font-weight: 600; }
.todo { color: #ffb36b; font-weight: 600; }
.actions { display: flex; flex-direction: column; gap: 8px; }

.sky { display: none; position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
@container (min-width: 1000px) and (min-height: 600px) { .sky { display: block; } }
.fly {
  position: absolute; width: 170px; height: 170px; opacity: 0; fill: none; stroke: #6fd0ff; stroke-width: 1.3;
  stroke-linejoin: round; stroke-linecap: round; filter: drop-shadow(0 0 6px #6fd0ff99);
  animation: 25s linear infinite backwards;
}
.bl { left: 40px; bottom: -57px; --x: 1; --y: -1; }
.br { right: 40px; bottom: -57px; --x: -1; --y: -1; }
.jet { animation-name: cruise; }
.rotor { animation-name: hover; }
@keyframes cruise {
  0% { opacity: 0; transform: translate(calc(var(--x) * -70px), 0) rotate(calc(var(--x) * 95deg)) scale(0.7); }
  3% { opacity: 0.8; transform: translate(0, 0) rotate(calc(var(--x) * 100deg)) scale(1.1); }
  8% { opacity: 0.8; transform: translate(calc(var(--x) * 60px), calc(var(--y) * 14px)) perspective(500px) rotate(calc(var(--x) * 75deg)) rotateY(calc(var(--x) * 50deg)) scale(1); }
  12% { opacity: 0.7; transform: translate(calc(var(--x) * 100px), calc(var(--y) * 4px)) perspective(500px) rotate(calc(var(--x) * 40deg)) rotateY(calc(var(--x) * 25deg)) scale(0.7); }
  18%, 100% { opacity: 0; transform: translate(calc(var(--x) * 150px), -60px) rotate(calc(var(--x) * 30deg)) scale(0.12); }
}
@keyframes hover {
  0% { opacity: 0; transform: translate(calc(var(--x) * -60px), 0) scale(0.7); }
  3% { opacity: 0.8; transform: translate(0, 0) rotate(calc(var(--x) * 10deg)) scale(1.05); }
  7% { opacity: 0.8; transform: translate(calc(var(--x) * 30px), calc(var(--y) * 20px)) rotate(0deg) scale(1.05); }
  11% { opacity: 0.75; transform: translate(calc(var(--x) * 70px), calc(var(--y) * 10px)) perspective(500px) rotate(calc(var(--x) * -14deg)) rotateY(calc(var(--x) * 55deg)) scale(0.8); }
  18%, 100% { opacity: 0; transform: translate(calc(var(--x) * 170px), -70px) rotate(calc(var(--x) * 18deg)) scale(0.12); }
}
@media (prefers-reduced-motion: reduce) {
  .item { animation-play-state: paused; }
  .sky { display: none !important; }
}

/* Small phones upright. */
@container (max-width: 420px) {
  .wrap { padding: 8px; }
  .card { padding: 16px; gap: 12px; }
  h1 { font-size: 25px; }
  p { font-size: 13px; }
  button { min-height: 44px; font-size: 15px; }
  .hero { flex-basis: 150px; }
  .item span { font-size: 15px; }
}
/* Phones sideways: the wheel beside the card. */
@container (orientation: landscape) and (max-height: 500px) {
  .wrap { flex-direction: row; gap: 8px; padding: 8px; }
  .hero { flex: 1 1 0; min-width: 0; height: 100%; }
  .card { flex: 1.25 1 0; min-width: 0; margin: auto 0; max-width: none; gap: 6px; padding: 12px; }
  h1 { font-size: 21px; }
  p { font-size: 12px; }
  .actions { flex-direction: row; }
  .actions button { flex: 1; min-height: 40px; font-size: 13px; padding: 0 8px; }
  .item span { font-size: 13px; }
}
</style>
