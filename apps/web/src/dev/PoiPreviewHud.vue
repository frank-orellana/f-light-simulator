<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { View } from '../render/scene';

export interface PreviewStats {
  slug: string;
  name: string;
  version?: number;
  origin?: 'bundled' | 'remote';
  shippable?: boolean;
  manifestMs: number;
  terrainMs: number;
  totalMs: number;
  runways: number;
  buildings: number;
  trees: number;
  imageryRings: number;
  worldReachKm: number;
  loading: boolean;
  error?: string;
}

const props = defineProps<{
  stats: PreviewStats;
  view: View;
}>();

const emit = defineEmits<{
  'update:view': [v: View];
  reload: [];
  exit: [];
}>();

const fps = ref(0);
const frameMs = ref(0);
const collapsed = ref(false);

const VIEWS: readonly { id: View; label: string }[] = [
  { id: 'ground', label: 'Ground' },
  { id: 'chase', label: 'Chase' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'onboard', label: 'Onboard' },
];

let raf = 0;
let frames = 0;
let lastSample = performance.now();

function tick(now: number) {
  frames++;
  const dt = now - lastSample;
  if (dt >= 500) {
    fps.value = Math.round((frames * 1000) / dt);
    frameMs.value = Math.round((dt / frames) * 10) / 10;
    frames = 0;
    lastSample = now;
  }
  raf = requestAnimationFrame(tick);
}

onMounted(() => {
  lastSample = performance.now();
  raf = requestAnimationFrame(tick);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
});
</script>

<template>
  <aside class="poi-hud" aria-label="POI 3D Preview developer info">
    <div class="hd">
      <div>
        <span class="badge">3D PREVIEW</span>
        <b>{{ props.stats.name || props.stats.slug }}</b>
        <span v-if="props.stats.version" class="muted">v{{ props.stats.version }}</span>
      </div>
      <div class="hd-btns">
        <button @click="collapsed = !collapsed">{{ collapsed ? 'Expand' : 'Hide' }}</button>
        <button @click="emit('exit')">Exit</button>
      </div>
    </div>

    <template v-if="!collapsed">
      <div v-if="props.stats.error" class="err">{{ props.stats.error }}</div>

      <div class="grid">
        <div>
          <span class="k">FPS</span>
          <span class="v" :class="{ warn: fps > 0 && fps < 40 }">{{ fps || '—' }} <small>({{ frameMs }} ms)</small></span>
        </div>
        <div>
          <span class="k">Source</span>
          <span class="v">
            {{ props.stats.origin ?? 'local' }}
            <span v-if="props.stats.shippable === false" class="tag warn">draft</span>
          </span>
        </div>
        <div>
          <span class="k">Manifest</span>
          <span class="v">{{ props.stats.loading ? '…' : `${props.stats.manifestMs} ms` }}</span>
        </div>
        <div>
          <span class="k">Terrain</span>
          <span class="v">{{ props.stats.loading ? '…' : `${props.stats.terrainMs} ms` }}</span>
        </div>
        <div>
          <span class="k">Total load</span>
          <span class="v">{{ props.stats.loading ? 'Loading…' : `${props.stats.totalMs} ms` }}</span>
        </div>
        <div>
          <span class="k">Imagery</span>
          <span class="v">{{ props.stats.imageryRings }} ring(s)</span>
        </div>
        <div>
          <span class="k">Runways</span>
          <span class="v">{{ props.stats.runways }}</span>
        </div>
        <div>
          <span class="k">Buildings</span>
          <span class="v">{{ props.stats.buildings.toLocaleString() }}</span>
        </div>
        <div>
          <span class="k">Trees</span>
          <span class="v">{{ props.stats.trees.toLocaleString() }}</span>
        </div>
        <div>
          <span class="k">World reach</span>
          <span class="v">±{{ props.stats.worldReachKm }} km</span>
        </div>
      </div>

      <div class="views">
        <button
          v-for="v in VIEWS"
          :key="v.id"
          :class="{ active: props.view === v.id }"
          @click="emit('update:view', v.id)"
        >
          {{ v.label }}
        </button>
        <button class="reload" :disabled="props.stats.loading" @click="emit('reload')">Reload</button>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.poi-hud {
  position: fixed;
  top: 10px;
  left: 10px;
  z-index: 30;
  width: 310px;
  max-width: calc(100vw - 20px);
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(13, 20, 28, 0.88);
  color: #eef3f7;
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(6px);
  font: 12px/1.35 system-ui, -apple-system, Segoe UI, sans-serif;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4);
}
.hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.hd-btns {
  display: flex;
  gap: 4px;
}
.badge {
  display: inline-block;
  margin-right: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  background: #2b5fd9;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
}
.muted {
  margin-left: 4px;
  color: #93a4b8;
  font-size: 11px;
}
.err {
  margin-top: 6px;
  padding: 4px 6px;
  border-radius: 4px;
  background: rgba(198, 40, 40, 0.25);
  color: #ffb4ab;
}
.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px 10px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}
.k {
  display: block;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #8fa1b5;
}
.v {
  font-size: 12.5px;
  font-weight: 600;
}
.v small {
  font-weight: 400;
  color: #9fb0c4;
}
.v.warn {
  color: #ffb74d;
}
.tag.warn {
  margin-left: 4px;
  padding: 0 4px;
  border-radius: 4px;
  background: #7a5200;
  color: #ffe08a;
  font-size: 10px;
}
.views {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 9px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}
button {
  padding: 3px 7px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.08);
  color: #eef3f7;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
button:hover {
  background: rgba(255, 255, 255, 0.16);
}
button.active {
  background: #2b5fd9;
  border-color: #2b5fd9;
}
button.reload {
  margin-left: auto;
  border-color: #4caf50;
  color: #b9f6ca;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
