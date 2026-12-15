<script setup lang="ts">
// A full-size aircraft's checklist (core checklists.ts), opened and closed with its key while
// flying: each phase's items, with the key that does it where there is one. Tapping an item
// ticks it; the ticks stay until untick all, or another aircraft is flown.
import { computed, ref, watch } from 'vue';
import { CHECKLISTS, type ChecklistKind } from '@f-light/core/checklists';
import type { KeyBindings } from '@f-light/core/keys';
import { t } from '../i18n';
import { keyLabel } from './keyHints';

const props = defineProps<{ kind: ChecklistKind; keys?: KeyBindings }>();
const emit = defineEmits<{ close: [] }>();
const phases = computed(() => CHECKLISTS[props.kind]);
const ticked = ref(new Set<string>());
watch(() => props.kind, () => { ticked.value = new Set(); });
function tick(id: string) {
  const next = new Set(ticked.value);
  if (!next.delete(id)) next.add(id);
  ticked.value = next;
}
</script>

<template>
  <aside class="checklist" :aria-label="t.checklist.title">
    <header>
      <h2>{{ t.checklist.title }}</h2>
      <button class="x" :aria-label="t.checklist.close" @click="emit('close')">×</button>
    </header>
    <p class="note">{{ t.checklist.note }}</p>
    <section v-for="phase in phases" :key="phase.id">
      <h3>{{ t.checklist.phases[kind][phase.id] }}</h3>
      <button
        v-for="item in phase.items" :key="item.id" class="item" role="checkbox"
        :aria-checked="ticked.has(`${phase.id}.${item.id}`)" @click="tick(`${phase.id}.${item.id}`)"
      >
        <span class="box">{{ ticked.has(`${phase.id}.${item.id}`) ? '✓' : '' }}</span>
        <span class="words">{{ t.checklist.items[kind][item.id] }}</span>
        <kbd v-if="'key' in item && keys?.[item.key]">{{ keyLabel(keys[item.key]) }}</kbd>
      </button>
    </section>
    <button class="clear" @click="ticked = new Set()">{{ t.checklist.clear }}</button>
  </aside>
</template>

<style scoped>
.checklist {
  position: fixed; top: 64px; right: 12px; z-index: 20; width: min(300px, 80vw); max-height: calc(100vh - 140px);
  overflow-y: auto; padding: 10px 12px; border-radius: 10px; background: rgba(12, 16, 22, 0.86); color: #eef2f6;
  font-size: 13px;
}
header { display: flex; align-items: center; justify-content: space-between; }
h2 { margin: 0; font-size: 15px; }
h3 { margin: 10px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #ffcf7a; }
.note { margin: 2px 0 0; color: #9fb0c0; font-size: 12px; }
.x { background: none; border: 0; color: inherit; font-size: 20px; cursor: pointer; }
.item {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 4px 2px; background: none; border: 0;
  color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.item[aria-checked='true'] .words { color: #8fa0b0; text-decoration: line-through; }
.box { flex: none; width: 16px; height: 16px; border: 1px solid #9fb0c0; border-radius: 3px; text-align: center; line-height: 15px; }
.words { flex: 1; }
kbd { flex: none; padding: 0 5px; border: 1px solid #5c6b7a; border-radius: 4px; font-size: 11px; }
.clear { margin-top: 8px; padding: 4px 10px; background: #2a3440; border: 0; border-radius: 6px; color: inherit; cursor: pointer; }
</style>
