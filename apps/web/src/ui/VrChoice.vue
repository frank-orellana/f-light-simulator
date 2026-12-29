<script setup lang="ts">
// On a headset, as a flight begins from the start menu: fly in VR, or stay in the browser's window.
// The flight waits behind it (App.vue).
import { onMounted, ref } from 'vue';
import { t } from '../i18n';
import { ensureFocus, moveFocus } from './controllerFocus';

defineProps<{ /** The headset is asked for its VR session. */ entering: boolean }>();
const emit = defineEmits<{ enter: []; flat: [] }>();

const cards = ref<HTMLElement>();
/** A browser gives VR only to a press it trusts: a trigger, a tap or a key, not a gamepad's button. */
const needsPress = ref(false);
onMounted(() => ensureFocus(cards.value!));

function enter() {
  needsPress.value = !(navigator.userActivation?.isActive ?? true);
  if (!needsPress.value) emit('enter');
}
const navigate = (dx: number, dy: number) => { moveFocus(cards.value!, dx, dy); };
const confirm = () => ensureFocus(cards.value!)?.click();
defineExpose({ navigate, confirm });
</script>

<template>
  <div
    class="backdrop" role="dialog" aria-modal="true" aria-labelledby="vr-choice"
    @keydown.left.prevent="navigate(-1, 0)" @keydown.right.prevent="navigate(1, 0)"
    @keydown.up.prevent="navigate(0, -1)" @keydown.down.prevent="navigate(0, 1)"
  >
    <div class="panel">
      <h2 id="vr-choice">{{ t.vrChoice.title }}</h2>
      <div ref="cards" class="cards">
        <button class="card immersive" :disabled="entering" @click="enter">
          <span class="mark" aria-hidden="true">3D</span>
          <span class="name">{{ t.vrChoice.enter }}</span>
          <span v-for="line in t.vrChoice.enterLines" :key="line" class="line">{{ line }}</span>
        </button>
        <button class="card" :disabled="entering" @click="emit('flat')">
          <span class="mark" aria-hidden="true">2D</span>
          <span class="name">{{ t.vrChoice.flat }}</span>
          <span v-for="line in t.vrChoice.flatLines" :key="line" class="line">{{ line }}</span>
        </button>
      </div>
      <p class="note" role="status">{{ needsPress ? t.vrChoice.needsPress : t.vrChoice.later }}</p>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed; inset: 0; z-index: 10; display: flex; overflow: auto;
  padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  background: #000b; font: 17px/1.4 system-ui, sans-serif; color: #eef3f7;
}
.panel { width: min(860px, 100%); margin: auto; }
h2 { margin: 0 0 16px; font-size: 28px; text-align: center; }
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.card {
  display: flex; flex-direction: column; align-items: flex-start; gap: 10px; min-height: 300px; padding: 24px;
  border-radius: 16px; background: #101923; border: 2px solid #2c3d4e; box-shadow: 0 14px 40px #000a;
  font: inherit; color: inherit; text-align: left; cursor: pointer;
}
.card:hover:not(:disabled) { border-color: #ff8a3d; background: #162230; }
.card:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 3px; }
.card:disabled { opacity: 0.6; cursor: default; }
.mark { padding: 4px 16px; border-radius: 12px; background: #253647; font-size: 44px; font-weight: 800; line-height: 1.2; }
.immersive .mark { background: #ff8a3d; color: #1a0d02; }
.name { font-size: 24px; font-weight: 700; line-height: 1.2; }
.line { color: #cfdbe6; }
.note { margin: 16px 0 0; text-align: center; color: #a9bac9; }
@media (max-width: 560px) {
  .cards { grid-template-columns: 1fr; }
  .card { min-height: 0; padding: 16px; }
}
@media (max-height: 480px) {
  h2 { margin-bottom: 10px; font-size: 20px; }
  .card { min-height: 0; padding: 14px; gap: 6px; font-size: 14px; }
  .mark { font-size: 26px; }
  .name { font-size: 18px; }
}
</style>
