<script setup lang="ts">
// The tools, down the side of the 3D view: pick, move or turn, and the grid.
import { computed } from 'vue';
import { t } from './i18n';
import type { GizmoMode } from './viewport';

const mode = defineModel<GizmoMode>('mode', { required: true });
const snap = defineModel<boolean>('snap', { required: true });
const tb = computed(() => t.builder);
const TOOLS: { mode: GizmoMode; key: string; icon: string }[] = [
  { mode: 'select', key: 'E', icon: 'M6 3l12 10.5-5.4.7 3 6-2.6 1.2-2.9-6L6 19z' },
  { mode: 'move', key: 'W', icon: 'M12 3v18M3 12h18M12 3L9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5' },
  { mode: 'turn', key: 'R', icon: 'M19.5 12a7.5 7.5 0 1 1-2.6-5.7M17.5 2.5v4.2h-4.2' },
];
const names = computed(() => ({ select: tb.value.select, move: tb.value.move, turn: tb.value.turn }));
</script>

<template>
  <div class="toolbar" role="toolbar" aria-orientation="vertical" :aria-label="tb.tools">
    <button
      v-for="tool in TOOLS" :key="tool.mode" :aria-pressed="mode === tool.mode" :aria-label="names[tool.mode]" :title="tb.tips[tool.mode]"
      @click="mode = tool.mode"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="tool.icon" :class="{ solid: tool.mode === 'select' }" /></svg><kbd>{{ tool.key }}</kbd>
    </button>
    <button class="apart" :aria-pressed="snap" :aria-label="tb.snap" :title="tb.tips.snap" @click="snap = !snap">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h16M4 15h16M9 4v16M15 4v16" /></svg><kbd>G</kbd>
    </button>
  </div>
</template>

<style scoped src="./panels.css"></style>
<style scoped>
.toolbar {
  position: absolute; top: 8px; left: 8px; display: flex; flex-direction: column; gap: 4px; padding: 4px;
  border-radius: 8px; background: #111c27e6; border: 1px solid #2c3d4e;
}
.toolbar button { position: relative; width: 40px; height: 40px; padding: 0; display: grid; place-items: center; }
.apart { margin-top: 6px; }
svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.solid { fill: currentColor; }
kbd { position: absolute; right: 3px; bottom: 1px; font: 10px system-ui, sans-serif; color: #8fa1b3; }
</style>
