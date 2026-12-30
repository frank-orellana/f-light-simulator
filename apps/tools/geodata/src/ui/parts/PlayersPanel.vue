<script setup lang="ts">
// The release to players, to the store picked here (place/stores.ts): release this build,
// go back to the one before, or take the map down. A store of test builds also takes it as a draft.
import { ref, watch } from 'vue';
import type { PlayerState } from '../../place/playerRelease.ts';
import type { StoreId } from '../../place/stores.ts';
import { t } from '../../i18n/index.ts';
import { api, type PlayersChange } from '../api.ts';

const props = defineProps<{ slug: string; name: string; built: number; shippable: boolean }>();
const store = ref<StoreId>('practice');
const state = ref<PlayerState>();
const address = ref('');
const takesDrafts = ref(false);
/** The settings file still to be filled in. */
const settings = ref('');
const busy = ref(false);
const msg = ref('');
const failed = (e: unknown) => { msg.value = `${t.common.failed}: ${e instanceof Error ? e.message : String(e)}`; };

async function load(): Promise<void> {
  const slug = props.slug, from = store.value;
  const current = () => slug === props.slug && from === store.value;
  try {
    const r = await api.players(slug, from);
    if (!current()) return;
    if (r.settings !== undefined) { settings.value = r.settings; return; }
    state.value = r.state;
    address.value = r.address;
    takesDrafts.value = r.takesDrafts;
  } catch (e) { if (current()) failed(e); }
}
watch([() => props.slug, store], () => {
  state.value = undefined;
  takesDrafts.value = false;
  msg.value = settings.value = address.value = '';
  load().catch(failed);
}, { immediate: true });

async function change(what: PlayersChange): Promise<void> {
  if (what === 'undo' && !confirm(t.players.confirmUndo(props.name, state.value?.undoTo ?? 0))) return;
  if (what === 'withdraw' && !confirm(t.players.confirmWithdraw(props.name))) return;
  if (what === 'withdraw-draft' && !confirm(t.players.confirmWithdrawDraft(props.name))) return;
  busy.value = true;
  msg.value = t.players.working;
  try {
    const r = await api.changePlayers(props.slug, store.value, what);
    msg.value = what === 'withdraw-draft' ? t.players.draftDown : what === 'draft' && r.version !== null ? t.players.draftDone(r.version)
      : r.version === null ? t.players.down : r.unchanged ? t.players.same(r.version) : t.players.done(r.version);
    if (r.missing) msg.value += ` ${t.players.missing(r.missing)}`;
    await load();
  } catch (e) { failed(e); } finally { busy.value = false; }
}
</script>

<template>
  <h3 :data-tip="t.players.tip">{{ t.players.title }}</h3>
  <select v-model="store" class="f" :disabled="busy" :aria-label="t.players.storeTip" :data-tip="t.players.storeTip">
    <option v-for="(name, id) in t.players.stores" :key="id" :value="id">{{ name }}</option>
  </select>
  <div class="target">
    <div class="m">
      <b v-if="settings">{{ t.players.notReady }}</b>
      <b v-else-if="state">{{ state.version === null ? t.players.none : state.restored ? t.players.restored(state.version, state.restored) : t.players.now(state.version) }}</b>
      <span role="status">{{ msg }}</span>
    </div>
    <div class="row">
      <button class="btn" :disabled="busy || !state || !shippable" :data-tip="shippable ? t.players.releaseTip(built) : t.release.blockedTip" @click="change('release')">{{ t.players.release }}</button>
      <button class="btn" :disabled="busy || !state?.undoTo" :data-tip="state?.undoTo ? t.players.undoTip(state.undoTo) : t.players.noUndo" @click="change('undo')">{{ t.players.undo }}</button>
      <button class="btn danger" :disabled="busy || state?.version == null" :data-tip="t.players.withdrawTip" @click="change('withdraw')">{{ t.players.withdraw }}</button>
    </div>
  </div>
  <div v-if="takesDrafts" class="target">
    <div class="m"><b v-if="state">{{ state.draft === null ? t.players.noDraft : t.players.draftNow(state.draft) }}</b></div>
    <div class="row">
      <button class="btn" :disabled="busy || !state || !shippable" :data-tip="shippable ? t.players.draftTip(built) : t.release.blockedTip" @click="change('draft')">{{ t.players.draft }}</button>
      <button class="btn danger" :disabled="busy || state?.draft == null" :data-tip="t.players.withdrawDraftTip" @click="change('withdraw-draft')">{{ t.players.withdrawDraft }}</button>
    </div>
  </div>
  <div class="hint">{{ settings ? t.players.fillIn(settings) : address && t.players.fly(address) }}</div>
</template>

<style scoped>
select { margin-bottom: 8px; }
</style>
