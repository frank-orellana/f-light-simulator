<script setup lang="ts">
// The guided calibration's first step when no controller is connected yet: press any button.
// The setup opens by itself once one is found (App); Exit or Escape leaves.
import { onBeforeUnmount, onMounted } from 'vue';
import { t } from '../i18n';
import { vWindow } from './windows';

const emit = defineEmits<{ exit: [] }>();
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') emit('exit'); };
onMounted(() => addEventListener('keydown', onKey));
onBeforeUnmount(() => removeEventListener('keydown', onKey));
</script>

<template>
  <div class="gc" role="dialog" v-window :aria-label="t.guided.title">
    <header><button @click="emit('exit')">{{ t.guided.exit }}</button></header>
    <main>
      <h1>{{ t.guided.connect.title }}</h1>
      <p>{{ t.guided.connect.text }}</p>
      <div class="big" aria-hidden="true">🎮</div>
      <p class="status" role="status">{{ t.guided.connect.waiting }}</p>
      <p class="hint">{{ t.guided.connect.notFound }}</p>
    </main>
  </div>
</template>

<style scoped>
.gc {
  position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column; overflow: auto;
  background: radial-gradient(ellipse at 50% 45%, #1b2c3d, #0d141c 70%); color: #eef3f7;
  font: 16px/1.35 system-ui, sans-serif; padding: max(12px, env(safe-area-inset-top)) 20px 20px; box-sizing: border-box;
}
header { display: flex; justify-content: flex-end; }
button {
  font: inherit; color: #eef3f7; background: #17222e; border: 1px solid #2c3d4e; border-radius: 10px;
  min-height: 44px; padding: 0 18px; cursor: pointer;
}
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
main { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; text-align: center; }
h1 { margin: 0; font-size: 36px; line-height: 1.05; }
p { margin: 0; color: #c2d0dc; max-width: 560px; }
.big {
  width: min(40vh, 140px); aspect-ratio: 1; border-radius: 50%; border: 3px solid #6fd0ff;
  display: grid; place-items: center; font-size: min(20vh, 48px); animation: pulse 1.6s ease-in-out infinite;
}
@keyframes pulse { 50% { transform: scale(1.08); border-color: #ff8a3d; } }
.status { color: #a9bac9; font-weight: 600; }
.hint { color: #7f93a6; font-size: 14px; }
@media (prefers-reduced-motion: reduce) { .big { animation: none; } }
</style>
