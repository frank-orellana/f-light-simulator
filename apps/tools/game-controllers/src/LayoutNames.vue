<script setup lang="ts">
// The names a layout goes by (a controller key or a whole Gamepad id), the same for all its mappings:
// where each was seen, and another one to add.
import { computed } from 'vue';
import type { ControllerLayout } from '@f-light/core/controllers/db';
import { isNamed } from '@f-light/core/controllers/match';
import { isSharedKey } from '@f-light/core/controllerInfo';
import { t } from './i18n';
import type { Seen } from './api';
import type { LivePad } from './livePads';

const props = defineProps<{ layout: ControllerLayout; modelId: string; seen: Seen[] | null; pads: LivePad[]; busy: boolean }>();
const emit = defineEmits<{ save: [layout: ControllerLayout] }>();
const g = t.controllerDb.ux.appliesTo;

/** "Firefox 162 Windows" without its version. */
const browser = (s: string) => s.replace(/ \d+/, '');
const names = computed(() => props.layout.names.map((name) => {
  const rows = (props.seen ?? []).filter((r) => r.key === name || r.ids.includes(name));
  const where = [...new Set(rows.flatMap((r) => r.saved).flatMap((s) => (s.browser ? [browser(s.browser)] : [])))];
  return { name, shared: isSharedKey(name), where, here: props.pads.some((p) => p.key === name || p.id === name) };
}));
/** Controllers connected or seen that no controller has yet, or that another layout of this one has. */
const more = computed(() => {
  const out = new Map<string, string>();
  for (const p of props.pads) if (!isNamed(props.layout, p)) out.set(p.key, g.connected(p.id));
  for (const r of props.seen ?? []) {
    if (out.has(r.key) || (r.modelId && r.modelId !== props.modelId)) continue;
    if (![r.key, ...r.ids].some((n) => props.layout.names.includes(n))) out.set(r.key, r.ids[0] ?? r.key);
  }
  return [...out].map(([key, text]) => ({ key, text }));
});

const save = (list: string[]) => emit('save', { ...props.layout, names: list });
function add(e: Event) {
  const el = e.target as HTMLSelectElement;
  if (el.value) save([...props.layout.names, el.value]);
  el.value = '';
}
function drop(name: string) {
  if (window.confirm(g.dropConfirm(name))) save(props.layout.names.filter((n) => n !== name));
}
</script>

<template>
  <div class="applies">
    <p class="small muted">{{ g.help }}</p>
    <ul v-if="names.length" class="channel-list">
      <li v-for="n in names" :key="n.name">
        <code class="name">{{ n.name }}</code>
        <span v-if="n.here" class="pill live" :title="g.hereTip">{{ t.controllerDb.ux.connectedPill }}</span>
        <span v-if="n.shared" class="small muted help" :title="t.controllerDb.ux.seenPage.xinput">{{ g.shared }}</span>
        <span v-if="n.where.length" class="small muted help" :title="g.seenInTip">{{ g.seenIn(n.where.join(', ')) }}</span>
        <button v-if="names.length > 1" type="button" class="icon" :disabled="busy" :title="g.drop" :aria-label="g.drop" @click="drop(n.name)">✕</button>
      </li>
    </ul>
    <select v-if="more.length" class="add-chip" :disabled="busy" :title="g.addTip" :aria-label="g.add" @change="add">
      <option value="">＋ {{ g.add }}</option>
      <option v-for="m in more" :key="m.key" :value="m.key">{{ m.text }}</option>
    </select>
  </div>
</template>
