// Live channel tracking, resting-value detection, liveValues, and game-readout preview (extracted from ModelPage.vue).
import { computed, reactive, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import { ACTION_MODE, type BrowserMapping, type ControllerDb, type KnownInput } from '@f-light/core/controllers/db';
import type { LiveValue } from '@f-light/core/controllers/drawing';
import type { resolvedChannels } from '@f-light/core/controllers/layouts';
import { controlsFromMapping } from '@f-light/core/controllers/match';
import { AUX_NAMES, CONTROL_NAMES, hatDirection, readControls, type SwitchSteps } from '@f-light/core/input';
import { auxValue } from '@web/ui/auxValue';
import type { LivePad } from './livePads';
import { channelName as nameOf } from './ui';

export interface LiveChannelsDeps {
  db: () => ControllerDb;
  values: Ref<Map<number, number[]>>;
  inputs: ComputedRef<KnownInput[]>;
  live: ComputedRef<{ pad: LivePad; mapping?: BrowserMapping; here?: boolean } | null>;
  strayPad: ComputedRef<LivePad | null>;
  shown: ComputedRef<BrowserMapping | undefined>;
  reads: ComputedRef<ReturnType<typeof resolvedChannels>>;
  inputLabel: (id: string) => string;
}

export function useLiveChannels(deps: LiveChannelsDeps) {
  // Each channel's resting value: its recorded rest, else what it read when first seen; and when
  // it last changed. An input lights while it is away from rest or still moving.
  const firstSeen = new Map<number, number[]>();
  const changedAt = new Map<number, number[]>();
  const lastValues = new Map<number, number[]>();
  const now = ref(0);

  watch(() => deps.values.value, (all) => {
    const t0 = performance.now();
    for (const [index, v] of all) {
      if (!firstSeen.has(index)) firstSeen.set(index, [...v]);
      const prev = lastValues.get(index) ?? v;
      const at = changedAt.get(index) ?? v.map(() => 0);
      v.forEach((x, i) => { if (Math.abs(x - (prev[i] ?? x)) > 0.08) at[i] = t0; });
      changedAt.set(index, at);
      lastValues.set(index, [...v]);
    }
    now.value = t0;
  });

  const movedChannels = computed(() => {
    const out = new Set<number>();
    const pad = deps.live.value?.pad ?? deps.strayPad.value;
    const v = pad && deps.values.value.get(pad.index);
    if (!pad || !v) return out;
    const rest = firstSeen.get(pad.index) ?? v;
    const at = changedAt.get(pad.index) ?? [];
    const channelRest = new Map((deps.live.value ? deps.reads.value : []).map((c) => [c.channel, c.rest]));
    v.forEach((x, i) => {
      const r = channelRest.get(i) ?? (i >= pad.axes ? 0 : rest[i] ?? 0);
      // Off its recorded rest and off where this one rested: a worn stick may rest far from the middle.
      if ((Math.abs(x - r) > 0.3 && Math.abs(x - (rest[i] ?? r)) > 0.3) || now.value - (at[i] ?? 0) < 600) out.add(i);
    });
    return out;
  });

  const litNow = computed(() => {
    const out = new Set<string>();
    for (const c of deps.live.value ? deps.reads.value : []) if (movedChannels.value.has(c.channel)) out.add(c.input);
    return out;
  });

  /** The inputs lit for the table: replaced only when they change, so its rows do not re-render
   *  every frame (padValues.ts). */
  const lit = shallowRef(new Set<string>());
  watch(litNow, (n) => {
    if (n.size !== lit.value.size || [...n].some((id) => !lit.value.has(id))) lit.value = n;
  });

  /** Raw channels of the connected controller, with what the mapping shown has on them. */
  const liveChannels = computed(() => {
    const pad = deps.live.value?.pad ?? deps.strayPad.value;
    const v = pad && deps.values.value.get(pad.index);
    if (!pad || !v) return [];
    const byChannel = new Map<number, string[]>();
    for (const c of deps.live.value ? deps.reads.value : []) byChannel.set(c.channel, [...(byChannel.get(c.channel) ?? []), deps.inputLabel(c.input)]);
    return v.map((x, i) => ({
      i, value: x, button: i >= pad.axes, name: nameOf(i, pad.axes),
      mapped: byChannel.get(i)?.join(', '), moved: movedChannels.value.has(i),
    }));
  });

  const everUnmapped = reactive(new Set<number>());
  /** Channels seen moving on this page: mapping one of them counts as tested here. */
  const everMoved = reactive(new Set<number>());
  watch(liveChannels, (list) => {
    for (const c of list) {
      if (c.moved) {
        if (deps.live.value?.here) everMoved.add(c.i);
        if (!c.mapped) everUnmapped.add(c.i);
      }
    }
  });
  // By its id: a save reads everything again, and what was moved still was.
  watch(() => deps.shown.value?.id, () => { everUnmapped.clear(); everMoved.clear(); });

  /** Where each mapped input sits now, read from the connected controller through the mapping
   *  shown, so the drawing moves with it: sticks lean, levers slide, hats point. */
  const liveValues = computed(() => {
    const out = new Map<string, LiveValue>();
    const l = deps.live.value;
    const v = l && deps.values.value.get(l.pad.index);
    if (!l || !v) return out;
    for (const c of deps.reads.value) {
      const input = deps.inputs.value.find((i) => i.id === c.input);
      const raw = v[c.channel];
      if (!input || raw === undefined) continue;
      const sign = c.sign ?? 1;
      if (input.kind === 'hat' || c.hat) {
        // One channel for both ways (no hat way set), or one fact per way.
        const d = hatDirection(raw);
        const was = out.get(input.id);
        const cur = typeof was === 'object' ? { ...was } : { x: 0, y: 0 };
        if (c.hat !== 'y') cur.x = d.x * (c.hat ? sign : 1);
        if (c.hat !== 'x') cur.y = -d.y * (c.hat ? sign : 1);
        out.set(input.id, cur);
      } else if (input.kind === 'stick') {
        // Throttle's sign makes +1 mean forward/up, whereas drawings count +1 as back/down (drawing.ts).
        const up = input.actions.some((a) => a.name === 'throttle');
        out.set(input.id, (up ? -sign : sign) * raw);
      }
      else if (input.kind !== 'button' && input.kind !== 'switch') {
        const onButton = c.channel >= l.pad.axes;
        out.set(input.id, onButton ? (sign === 1 ? raw : 1 - raw) : (sign * raw + 1) / 2);
      }
    }
    return out;
  });

  // --- As the game reads it: the default actions through the mapping shown, flown by the game's own code
  // (controlsFromMapping, readControls), in Mode 2 as the actions are written, on the game's sticks.
  const gameMapping = computed(() => (deps.shown.value ? controlsFromMapping(deps.db(), deps.shown.value, ACTION_MODE) : {}));
  const gameSteps: SwitchSteps = {};
  const gameControls = computed(() => {
    const v = deps.live.value && deps.values.value.get(deps.live.value.pad.index);
    return v ? readControls(v, gameMapping.value, gameSteps) : null;
  });
  const gameBound = computed(() => Object.fromEntries(CONTROL_NAMES.map((n) => [n, !!gameMapping.value[n]])));
  const gameAux = computed(() => AUX_NAMES.filter((n) => gameMapping.value[n]).map((n) => {
    const v = gameControls.value?.aux?.[n];
    return { name: n, now: v, value: v === undefined ? '–' : auxValue(n, v) };
  }));

  return {
    firstSeen,
    movedChannels,
    litNow,
    lit,
    liveChannels,
    everUnmapped,
    everMoved,
    liveValues,
    gameMapping,
    gameControls,
    gameBound,
    gameAux,
  };
}
