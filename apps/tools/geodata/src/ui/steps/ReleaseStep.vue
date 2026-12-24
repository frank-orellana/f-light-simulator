<script setup lang="ts">
// Release: the licence checklist, then where players get the place: Online (the places index every
// build downloads from; in dev this tool's, in prod R2 behind the CDN, still to do) and bundled in the
// app (apps/web/public/places), for the builds picked (bundleIn: pnpm places:bundle keeps it in those
// alone; the others download it).
import { computed, ref, watch } from 'vue';
import { t } from '../../i18n/index.ts';
import { api } from '../api.ts';
import PlayersPanel from '../parts/PlayersPanel.vue';
import StepPanel from '../parts/StepPanel.vue';
import { loadPlaces, store } from '../store.ts';
import type { PlaceDetail } from '../types.ts';
import { bytes } from '../util.ts';

const props = defineProps<{ detail: PlaceDetail }>();
const emit = defineEmits<{ reload: [] }>();
const pl = computed(() => props.detail.poi.place);
const inApp = computed(() => pl.value?.bundledVersion != null);
const isOnline = computed(() => props.detail.online);
const want = ref(inApp.value);
const wantOnline = ref(isOnline.value || props.detail.status === 'notReleased');
watch(inApp, (v) => { want.value = v; });
watch(isOnline, (v) => { wantOnline.value = v; });
/** Bundled needs Online, so the same version is everywhere (design/README.md, Published vs bundled). */
function setApp(on: boolean): void {
  want.value = on;
  if (on) wantOnline.value = true;
}
const busy = ref(false);
const msg = ref('');
const TARGETS = ['web', 'android', 'ios', 'desktop', 'steam', 'quest'] as const;
type Target = typeof TARGETS[number];
/** The builds that carry it offline (its settings' bundleIn), and those picked here. */
const builds = computed<Target[]>(() => TARGETS.filter((k) => props.detail.settings.bundleIn?.includes(k)));
const picked = ref<Target[]>([...builds.value]);
watch(builds, (v) => { picked.value = [...v]; });
const buildsChanged = computed(() => picked.value.join() !== builds.value.join());
function pick(k: Target, on: boolean): void {
  picked.value = TARGETS.filter((x) => (x === k ? on : picked.value.includes(x)));
}
const buildNames = (list: Target[]) => (list.length ? list.map((k) => t.release.targets[k]).join(', ') : t.release.noBuilds);

const sourceName = (id: string) => store.sources.find((x) => x.id === id)?.name ?? id;
const plan = computed<string[]>(() => {
  const b = pl.value;
  if (!b) return [];
  const out: string[] = [];
  if (wantOnline.value && !isOnline.value) out.push(t.release.willPublish(b.version));
  if (!wantOnline.value && isOnline.value) out.push(t.release.willUnpublish);
  if (want.value && !inApp.value) out.push(t.release.willAdd(b.version));
  if (want.value && b.syncState === 'stale') out.push(t.release.willUpdate(b.bundledVersion ?? 0, b.version));
  if (!want.value && inApp.value) out.push(t.release.willRemove(b.bundledVersion ?? 0));
  if (buildsChanged.value) out.push(t.release.willPick(buildNames(picked.value)));
  return out;
});

async function apply(): Promise<void> {
  const b = pl.value;
  if (!b || !plan.value.length) return;
  if (!want.value && inApp.value && !confirm(t.release.confirmRemove(props.detail.settings.name))) return;
  busy.value = true;
  msg.value = '';
  try {
    const slug = props.detail.settings.slug;
    if (wantOnline.value !== isOnline.value) await api.saveSettings(slug, { online: wantOnline.value ? true : null });
    // Into place.json with its version counted up: the app's copy then needs it again.
    const repicked = buildsChanged.value;
    if (repicked) await api.setBundleIn(slug, picked.value);
    if (want.value && (!inApp.value || b.syncState === 'stale' || repicked)) await api.bundle(slug);
    if (!want.value && inApp.value) await api.unbundle(slug);
    msg.value = t.release.applied;
  } catch (e) {
    msg.value = `${t.common.failed}: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    busy.value = false;
    await loadPlaces();
    emit('reload');
  }
}
</script>

<template>
  <StepPanel step="release">
    <div v-if="msg" class="notice">{{ msg }}</div>
    <div v-if="!pl" class="notice">{{ t.release.notBuilt }}</div>
    <div v-else-if="pl.needsRebuild" class="notice err">{{ t.release.oldBuild }}</div>
    <template v-else>
      <h3 :data-tip="t.release.licencesTip">{{ t.overview.licences }}</h3>
      <div class="small" style="margin-bottom:6px">
        <span class="chip" :class="pl.shippable ? 'ok' : 'err'">{{ pl.shippable ? t.release.canShip : t.release.cannotShip }}</span>
        · {{ t.overview.sources(pl.sources.length) }}
      </div>
      <ul class="gate">
        <li v-for="src in pl.sources" :key="src.id" :data-tip="src.licence">
          <span class="i" :class="src.commercialRedistribution === 'yes' ? 'ok' : 'no'">{{ src.commercialRedistribution === 'yes' ? '✓' : '✕' }}</span>
          <span><b>{{ sourceName(src.id) }}</b><span v-if="src.vintage" class="muted"> · {{ src.vintage }}</span><br>
            <span class="small muted">{{ src.credit ? t.release.credit(src.credit) : t.release.noCredit }}</span></span>
        </li>
      </ul>
      <div v-for="r in pl.reasons" :key="r" class="small err-text">{{ r }}</div>

      <h3 :data-tip="t.release.onlineTip">{{ t.release.publish }}</h3>
      <div class="target" :class="{ chg: wantOnline !== isOnline }">
        <div class="m"><b>{{ t.release.online }}</b><span>{{ t.release.onlineText }}</span></div>
        <button class="tgl" :class="{ on: wantOnline }" :disabled="(!pl.shippable && !isOnline) || want"
          :data-tip="want ? t.release.onlineNeeded : pl.shippable ? t.release.onlineToggleTip : t.release.blockedTip" @click="wantOnline = !wantOnline"></button>
      </div>
      <div class="hint">{{ t.release.onlineLater }}</div>

      <PlayersPanel :slug="detail.settings.slug" :name="detail.settings.name" :built="pl.version" :shippable="pl.shippable" />

      <h3 :data-tip="t.release.appTip">{{ t.release.bundle }}</h3>
      <div class="target" :class="{ chg: plan.length }">
        <div class="m">
          <b>{{ t.release.appAll }}</b>
          <span>{{ inApp ? t.release.appNow(pl.bundledVersion ?? 0, pl.version) : t.release.appNot }} · {{ bytes(pl.totalBytes) }}</span>
        </div>
        <button class="tgl" :class="{ on: want }" :disabled="!pl.shippable && !inApp" :data-tip="pl.shippable ? t.release.appToggleTip : t.release.blockedTip" @click="setApp(!want)"></button>
      </div>
      <h3 :data-tip="t.release.buildsTip">{{ t.release.builds }}</h3>
      <div class="row">
        <label v-for="k in TARGETS" :key="k" class="check" :data-tip="pl.shippable || picked.includes(k) ? t.release.buildTip(t.release.targets[k]) : t.release.blockedTip">
          <input type="checkbox" :checked="picked.includes(k)" :disabled="busy || (!pl.shippable && !picked.includes(k))" @change="pick(k, ($event.target as HTMLInputElement).checked)">
          <span>{{ t.release.targets[k] }}</span>
        </label>
      </div>
      <div class="hint">{{ want ? t.release.targetsHint : t.release.targetsNotInApp }}</div>

      <h3>{{ t.release.what }}</h3>
      <ul class="gate">
        <li v-for="p in plan" :key="p"><span class="i ok">•</span><span>{{ p }}</span></li>
        <li v-if="!plan.length" class="muted">{{ t.release.nothing }}</li>
      </ul>
    </template>
    <template #primary>
      <button class="btn pri big" :disabled="busy || !plan.length" @click="apply">{{ plan.length ? t.release.apply(plan.length) : t.release.upToDate }}</button>
    </template>
  </StepPanel>
</template>
