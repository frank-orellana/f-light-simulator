<script setup lang="ts">
// The release to players, on the practice store for now (place/playerRelease.ts): release this build,
// go back to the one before, or take the map down.
import { ref, watch } from 'vue';
import type { PlayerState } from '../../place/playerRelease.ts';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';

const props = defineProps<{ slug: string; name: string; built: number; shippable: boolean }>();
const state = ref<PlayerState>();
const busy = ref(false);
const msg = ref('');
const failed = (e: unknown) => { msg.value = `${t.common.failed}: ${e instanceof Error ? e.message : String(e)}`; };

async function load(): Promise<void> {
  const slug = props.slug;
  try {
    const { practice } = await api.players(slug);
    if (slug === props.slug) state.value = practice;
  } catch (e) { failed(e); }
}
watch(() => props.slug, () => { state.value = undefined; msg.value = ''; load().catch(failed); }, { immediate: true });

async function change(what: 'release' | 'undo' | 'withdraw'): Promise<void> {
  if (what === 'undo' && !confirm(t.players.confirmUndo(props.name, state.value?.undoTo ?? 0))) return;
  if (what === 'withdraw' && !confirm(t.players.confirmWithdraw(props.name))) return;
  busy.value = true;
  msg.value = t.players.working;
  try {
    const r = await api.changePlayers(props.slug, 'practice', what);
    msg.value = r.version === null ? t.players.down : r.unchanged ? t.players.same(r.version) : t.players.done(r.version);
    await load();
  } catch (e) { failed(e); } finally { busy.value = false; }
}
</script>

<template>
  <h3 :data-tip="t.players.tip">{{ t.players.title }}</h3>
  <div class="target">
    <div class="m">
      <b v-if="state">{{ state.version === null ? t.players.none : state.restored ? t.players.restored(state.version, state.restored) : t.players.now(state.version) }}</b>
      <span role="status">{{ msg }}</span>
    </div>
    <div class="row">
      <button class="btn" :disabled="busy || !shippable" :data-tip="shippable ? t.players.releaseTip(built) : t.release.blockedTip" @click="change('release')">{{ t.players.release }}</button>
      <button class="btn" :disabled="busy || !state?.undoTo" :data-tip="state?.undoTo ? t.players.undoTip(state.undoTo) : t.players.noUndo" @click="change('undo')">{{ t.players.undo }}</button>
      <button class="btn danger" :disabled="busy || state?.version == null" :data-tip="t.players.withdrawTip" @click="change('withdraw')">{{ t.players.withdraw }}</button>
    </div>
  </div>
  <div class="hint">{{ t.players.hint }}</div>
</template>
