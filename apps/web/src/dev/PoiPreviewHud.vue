<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../i18n';
import { treeOptions } from './treeSelection';
import type { GraphicsPreset, GraphicsSettings, Season } from '@f-light/core/settings';
import type { Vec3 } from '@f-light/core/math';
import type { DebugLayers, FrameCost, View } from '../render/scene';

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
  targets: Partial<Record<'oak' | 'pine', Vec3>>;
  imageryRings: number;
  worldReachKm: number;
  startPos?: Vec3;
  startHeadingDeg?: number;
  pilotPos?: Vec3;
  loading: boolean;
  error?: string;
}

const props = defineProps<{
  stats: PreviewStats;
  view: View;
  freeCamera: boolean;
  telemetry: boolean;
  layers: DebugLayers;
  graphics: GraphicsSettings;
  preset: GraphicsPreset | 'custom';
  readMetrics: () => { cost: FrameCost; cam: Vec3; fixed: boolean } | undefined;
}>();

const emit = defineEmits<{
  'update:view': [v: View];
  'update:freeCamera': [on: boolean];
  'update:telemetry': [on: boolean];
  'update:layer': [key: keyof DebugLayers, value: boolean];
  'set-preset': [preset: GraphicsPreset];
  'set-season': [season: Season];
  'set-shadows': [on: boolean];
  'refresh-trees': [experimental: boolean];
  'focus-trees': [kind: 'oak' | 'pine'];
  'reset-camera': [];
  'focus-point': [target: Vec3];
  reload: [];
  exit: [];
}>();

const params = new URLSearchParams(location.search);
const selection = ref<Record<string, string>>(Object.fromEntries(Object.entries(treeOptions).map(([key, values]) =>
  [key, values.find(v => v === params.get(key)) ?? values[0]])));
const fixed = ref(false);
function changeTree(key: string, value: string) {
  selection.value[key] = value;
  const url = new URL(location.href);
  url.searchParams.set(key, value);
  history.replaceState(history.state, '', url);
  fixed.value = false;
  emit('refresh-trees', selection.value.tree_model === 'new');
}

const fps = ref(0);
const frameMs = ref(0);
const draws = ref(0);
const trianglesK = ref(0);
const cpuMs = ref(0);
const camPos = ref<Vec3>([0, 0, 0]);
const collapsed = ref(false);

const VIEWS: readonly { id: View; label: string }[] = [
  { id: 'ground', label: 'Ground' },
  { id: 'chase', label: 'Chase' },
  { id: 'cockpit', label: 'Cockpit' },
];

const PRESETS: readonly GraphicsPreset[] = ['low', 'medium', 'high'];

const LAYER_ITEMS: readonly { key: keyof DebugLayers; label: string }[] = [
  { key: 'trees', label: 'Trees' },
  { key: 'buildings', label: 'Buildings' },
  { key: 'runways', label: 'Runway overlay' },
  { key: 'worldTerrain', label: 'World terrain' },
  { key: 'markers', label: 'Pilot & start' },
  { key: 'wireframe', label: 'Wireframe' },
  { key: 'fog', label: 'Fog / haze' },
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
    const m = props.readMetrics();
    if (m) {
      draws.value = m.cost.draws;
      trianglesK.value = Math.round(m.cost.triangles / 100) / 10;
      cpuMs.value = Math.round(m.cost.cpu * 10) / 10;
      camPos.value = m.cam;
      fixed.value = m.fixed;
    }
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

function pickView(v: View) {
  emit('update:freeCamera', false);
  emit('update:view', v);
}
</script>

<template>
  <aside class="poi-hud" aria-label="POI 3D Preview developer info">
    <div class="hd">
      <div class="title-wrap">
        <span class="badge">DEV PREVIEW</span>
        <b>{{ props.stats.name || props.stats.slug }}</b>
        <span v-if="props.stats.version" class="muted">v{{ props.stats.version }}</span>
      </div>
      <div class="hd-btns">
        <button @click="collapsed = !collapsed">{{ collapsed ? 'Expand' : 'Hide' }}</button>
        <button @click="emit('exit')">Exit</button>
      </div>
    </div>

    <template v-if="!collapsed">
      <div class="subbar">
        <label class="tel-toggle">
          <input
            type="checkbox"
            :checked="props.telemetry"
            @change="emit('update:telemetry', ($event.target as HTMLInputElement).checked)"
          >
          Telemetry: <b :class="props.telemetry ? 'warn-txt' : 'ok'">{{ props.telemetry ? 'ON' : 'OFF' }}</b>
        </label>
        <span>Source: <b>{{ props.stats.origin ?? 'local' }}</b><span v-if="props.stats.shippable === false" class="tag warn">draft</span></span>
      </div>

      <div v-if="props.stats.error" class="err">{{ props.stats.error }}</div>

      <div class="grid">
        <div>
          <span class="k">FPS / Frame</span>
          <span class="v" :class="{ warn: fps > 0 && fps < 40 }">{{ fps || '—' }} <small>({{ frameMs }} ms)</small></span>
        </div>
        <div>
          <span class="k">Draws / Tris</span>
          <span class="v">{{ draws }} <small>/ {{ trianglesK }}k</small></span>
        </div>
        <div>
          <span class="k">CPU / Load</span>
          <span class="v">{{ cpuMs }} ms <small>/ {{ props.stats.loading ? '…' : `${props.stats.totalMs} ms` }}</small></span>
        </div>
        <div>
          <span class="k">Manifest / Terr</span>
          <span class="v">{{ props.stats.loading ? '…' : `${props.stats.manifestMs} / ${props.stats.terrainMs} ms` }}</span>
        </div>
        <div>
          <span class="k">Cam (x, y, z)</span>
          <span class="v mono">{{ Math.round(camPos[0]) }}, {{ Math.round(camPos[1]) }}, {{ Math.round(camPos[2]) }} m</span>
        </div>
        <div>
          <span class="k">Imagery / Reach</span>
          <span class="v">{{ props.stats.imageryRings }} rings <small>±{{ props.stats.worldReachKm }} km</small></span>
        </div>
        <div>
          <span class="k">Runways / Bldgs</span>
          <span class="v">{{ props.stats.runways }} <small>/ {{ props.stats.buildings.toLocaleString() }}</small></span>
        </div>
        <div>
          <span class="k">Trees</span>
          <span class="v">{{ props.stats.trees.toLocaleString() }}</span>
        </div>
      </div>

      <div class="sec">
        <div class="sec-hd">{{ t.treeTrial.title }}</div>
        <div class="row">
          <button v-for="value in treeOptions.tree_model" :key="value" :class="{active: selection.tree_model === value}"
            @click="changeTree('tree_model', value)">{{ t.treeTrial[value] }}</button>
          <button :disabled="!props.stats.targets.oak" @click="emit('focus-trees', 'oak')">{{ t.treeTrial.focusOak }}</button>
          <button :disabled="!props.stats.targets.pine" @click="emit('focus-trees', 'pine')">{{ t.treeTrial.focusPine }}</button>
        </div>
        <template v-if="selection.tree_model === 'new'">
          <div class="row trial">
            <template v-for="(choices, key) in treeOptions" :key="key">
              <label v-if="key !== 'tree_model'">{{ t.treeTrial[key] }}
                <select :value="selection[key]" @change="changeTree(key, ($event.target as HTMLSelectElement).value)">
                  <option v-for="v in choices" :key="v" :value="v">{{ v === 'preset' ? t.treeTrial.preset : v }}</option>
                </select>
              </label>
            </template>
          </div>
          <small :class="{ 'warn-txt': !fixed }">{{ props.graphics.scenery === 'low' ? t.treeTrial.low : fixed ? t.treeTrial.ready : t.treeTrial.wait }}</small>
        </template>
      </div>

      <div class="sec">
        <div class="sec-hd">Camera</div>
        <div class="cam-help">Left-drag: orbit · Right / Shift-drag: pan · Wheel: zoom</div>
        <div class="row">
          <button :class="{ active: props.freeCamera }" @click="emit('update:freeCamera', true)">Free Orbit</button>
          <button v-if="props.freeCamera" @click="emit('reset-camera')">Reset</button>
          <button
            v-for="v in VIEWS"
            :key="v.id"
            :class="{ active: !props.freeCamera && props.view === v.id }"
            @click="pickView(v.id)"
          >
            {{ v.label }}
          </button>
          <button class="reload" :disabled="props.stats.loading" @click="emit('reload')">Reload</button>
        </div>
        <div v-if="props.stats.startPos || props.stats.pilotPos" class="row markers-row">
          <button
            v-if="props.stats.startPos"
            title="Focus free camera on aircraft start"
            @click="emit('focus-point', props.stats.startPos)"
          >
            <i class="dot start" /> Start ({{ String(props.stats.startHeadingDeg ?? 0).padStart(3, '0') }}°)
          </button>
          <button
            v-if="props.stats.pilotPos"
            title="Focus free camera on RC pilot position"
            @click="emit('focus-point', props.stats.pilotPos)"
          >
            <i class="dot pilot" /> Pilot
          </button>
        </div>
      </div>

      <div class="sec">
        <div class="sec-hd">Layers &amp; Debug</div>
        <div class="checks">
          <label v-for="item in LAYER_ITEMS" :key="item.key">
            <input
              type="checkbox"
              :checked="props.layers[item.key]"
              @change="emit('update:layer', item.key, ($event.target as HTMLInputElement).checked)"
            >
            {{ item.label }}
          </label>
        </div>
      </div>

      <div class="sec">
        <div class="sec-hd">Graphics (session only)</div>
        <div class="row">
          <button
            v-for="p in PRESETS"
            :key="p"
            :class="{ active: props.preset === p }"
            @click="emit('set-preset', p)"
          >
            {{ p }}
          </button>
          <button
            :class="{ active: props.graphics.shadows !== 'off' }"
            @click="emit('set-shadows', props.graphics.shadows === 'off')"
          >
            Shadows
          </button>
          <button
            @click="emit('set-season', props.graphics.season === 'summer' ? 'autumn' : 'summer')"
          >
            {{ props.graphics.season === 'summer' ? 'Summer' : 'Autumn' }}
          </button>
        </div>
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
  width: 340px;
  max-width: calc(100vw - 20px);
  max-height: calc(100vh - 20px);
  overflow-y: auto;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(13, 20, 28, 0.9);
  color: #eef3f7;
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(6px);
  font: 12px/1.35 system-ui, -apple-system, Segoe UI, sans-serif;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
}
.hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.title-wrap {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hd-btns {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}
.subbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 6px;
  font-size: 11px;
  color: #9fb0c4;
}
.tel-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
.ok {
  color: #81c784;
}
.warn-txt {
  color: #ffb74d;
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
  font-size: 12px;
  font-weight: 600;
}
.v.mono {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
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
.sec {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}
.sec-hd {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #8fa1b5;
  margin-bottom: 5px;
}
.cam-help {
  font-size: 10.5px;
  color: #8fa1b5;
  margin: -2px 0 6px;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.checks {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px 8px;
  font-size: 11.5px;
}
.checks label {
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}
button {
  padding: 3px 7px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.08);
  color: #eef3f7;
  font: inherit;
  font-size: 11px;
  text-transform: capitalize;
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
.trial { margin: 6px 0; }
.trial label { display: flex; gap: 3px; align-items: center; }
.trial select { color: white; background: #243748; border: 1px solid #789; border-radius: 4px; padding: 3px; }
.markers-row {
  margin-top: 5px;
}
.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid #fff;
  margin-right: 4px;
  vertical-align: -1px;
}
.dot.start {
  background: #ff8a3d;
}
.dot.pilot {
  background: #1a7f37;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
