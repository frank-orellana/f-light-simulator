<script setup lang="ts">
// What each part of the player's controller does, to look up in flight (the ? beside the controller
// icon), which waits meanwhile: an Xbox-style one or a T.Flight HOTAS One drawn as in its setup, any other as a list by the
// maker's names, and the keys. Only what the aircraft flown uses. A part moved lights up.
import { computed, onMounted, ref } from 'vue';
import { mappingOf, type AuxGroup } from '@f-light/core/auxGroups';
import { gamepadPartLabel, type GamepadPart } from '@f-light/core/controllers/gamepadParts';
import type { HotasChannel } from '@f-light/core/controllers/hotasParts';
import { joyconPartLabel } from '@f-light/core/controllers/joyconParts';
import { switchProPartLabel, type SwitchProPart } from '@f-light/core/controllers/switchProParts';
import { pocketPartLabel, type PocketChannel } from '@f-light/core/controllers/pocketParts';
import { emaxE8PartLabel, type EmaxE8Channel } from '@f-light/core/controllers/emaxE8Parts';
import { AUX_NAMES, CONTROL_NAMES, type Binding, type InputName, type Mapping } from '@f-light/core/input';
import { KEY_GROUPS, KEY_GROUP_NAMES, type KeyBindings } from '@f-light/core/keys';
import { t } from '../i18n';
import { inputLabel } from './inputLabel';
import { keyLabel } from './keyHints';
import { useMovedInputs } from './movedInputs';
import HotasDrawing from './HotasDrawing.vue';
import JoyConDrawing from './JoyConDrawing.vue';
import SwitchProDrawing from './SwitchProDrawing.vue';
import PocketDrawing from './PocketDrawing.vue';
import EmaxE8Drawing from './EmaxE8Drawing.vue';
import PadDrawing from './PadDrawing.vue';
import type { JoyConParts } from './xboxParts';
import { vWindow } from './windows';

const props = defineProps<{
  /** The controller, if one is set up: its name, controls and how many axes it has. parts, hotas, joycon, switchPro, pocket, emaxE8: to draw it. */
  pad?: { name: string; mapping: Mapping; axes: number; parts: ReadonlyMap<number, GamepadPart> | null; hotas: ReadonlyMap<number, HotasChannel> | null; joycon: JoyConParts | null; switchPro: ReadonlyMap<number, SwitchProPart> | null; pocket: ReadonlyMap<number, PocketChannel> | null; emaxE8: ReadonlyMap<number, EmaxE8Channel> | null };
  /** The keys, on a computer. */
  keys?: KeyBindings;
  /** The kind of aircraft flown. */
  kind: AuxGroup;
  /** Flying by the keys now: they are shown first. */
  keysFirst: boolean;
}>();
const emit = defineEmits<{ close: []; change: [] }>();

const tab = ref<'pad' | 'keys'>(props.pad && !(props.keysFirst && props.keys) ? 'pad' : 'keys');
const mapping = computed(() => mappingOf(props.kind, props.pad?.mapping ?? {}));
const moved = useMovedInputs(() => mapping.value).controls;
/** What moves a control: a gamepad's stick or physical button by name when known. */
function inputOf(b: Binding) {
  const part = props.pad!.parts?.get(b.channel) ?? props.pad!.joycon?.parts.get(b.channel) ?? props.pad!.switchPro?.get(b.channel) ?? props.pad!.pocket?.get(b.channel)?.part ?? props.pad!.emaxE8?.get(b.channel)?.part;
  const stick = /^(left|right)-([xy])$/.exec(part ?? '');
  if (stick) return t.controlsCard.stick[stick[1] as 'left' | 'right'](stick[2] === 'x' ? '↔' : '↕');
  const fallback = (ch: number) => {
    const j = props.pad!.joycon?.parts.get(ch);
    if (j) return joyconPartLabel(j);
    const sp = props.pad!.switchPro?.get(ch);
    if (sp) return switchProPartLabel(sp);
    const pk = props.pad!.pocket?.get(ch);
    if (pk) return pocketPartLabel(pk.part);
    const e8 = props.pad!.emaxE8?.get(ch);
    if (e8) return emaxE8PartLabel(e8.part);
    const g = props.pad!.parts?.get(ch);
    return g ? gamepadPartLabel(g) : undefined;
  };
  return inputLabel(b, props.pad!.axes, true, fallback);
}
const rows = computed(() => ([...CONTROL_NAMES, ...AUX_NAMES] as InputName[]).flatMap((name) => {
  const b = mapping.value[name];
  return b ? [{ name, does: name in t.controls ? t.controls[name as keyof typeof t.controls] : t.auxControls[name as keyof typeof t.auxControls], input: inputOf(b) }] : [];
}));
const groups = computed(() => KEY_GROUP_NAMES.filter((g) => g === 'sticks' || g === 'all' || g === 'simulator' || g === props.kind)
  .map((g) => ({ name: g === 'sticks' ? t.keySticks : t.setupScreen.groups[g], keys: [
    ...KEY_GROUPS[g].filter((a) => props.keys?.[a]).map((a) => ({ does: t.keyActions[a], key: keyLabel(props.keys![a]) })),
    ...(g === 'simulator' ? [{ does: t.inGame.menu, key: keyLabel('Escape') }] : []),
  ] })));

const close = ref<HTMLButtonElement>();
onMounted(() => close.value?.focus());
</script>

<template>
  <div class="veil" @click.self="emit('close')">
    <div class="card" role="dialog" v-window aria-labelledby="controls-card-title">
      <header>
        <h2 id="controls-card-title">{{ tab === 'pad' && pad ? pad.name : t.keyboard }}</h2>
        <div v-if="pad && keys" class="tabs" role="tablist">
          <button role="tab" :aria-selected="tab === 'pad'" @click="tab = 'pad'">{{ t.controlsCard.controller }}</button>
          <button role="tab" :aria-selected="tab === 'keys'" @click="tab = 'keys'">{{ t.keyboard }}</button>
        </div>
        <button ref="close" class="x" :aria-label="t.close" @click="emit('close')">×</button>
      </header>
      <div class="scroll">
        <template v-if="tab === 'pad' && pad">
          <PadDrawing v-if="pad.parts" class="drawn" :parts="pad.parts" :mapping="mapping" />
          <HotasDrawing v-else-if="pad.hotas" class="drawn" :parts="pad.hotas" :mapping="mapping" />
          <JoyConDrawing v-else-if="pad.joycon" class="drawn" :kind="pad.joycon.kind" :parts="pad.joycon.parts" :mapping="mapping" />
          <SwitchProDrawing v-else-if="pad.switchPro" class="drawn" :parts="pad.switchPro" :mapping="mapping" />
          <PocketDrawing v-else-if="pad.pocket" class="drawn" :parts="pad.pocket" :mapping="mapping" />
          <EmaxE8Drawing v-else-if="pad.emaxE8" class="drawn" :parts="pad.emaxE8" :mapping="mapping" />
          <dl :class="{ 'if-small': pad.parts || pad.hotas || pad.joycon || pad.switchPro || pad.pocket || pad.emaxE8 }">
            <div v-for="r in rows" :key="r.name" :class="{ hot: moved.has(r.name) }"><dt>{{ r.does }}</dt><dd>{{ r.input }}</dd></div>
          </dl>
        </template>
        <template v-for="g in groups" v-else :key="g.name">
          <h3>{{ g.name }}</h3>
          <dl><div v-for="k in g.keys" :key="k.does"><dt>{{ k.does }}</dt><dd><kbd>{{ k.key }}</kbd></dd></div></dl>
        </template>
      </div>
      <footer>
        <span>{{ tab === 'pad' ? t.controlsCard.tryIt : '' }}</span>
        <button @click="emit('change')">{{ t.controlsCard.change }}</button>
      </footer>
    </div>
  </div>
</template>

<style scoped src="./fingers.css"></style>
<style scoped>
.veil {
  position: fixed; inset: 0; z-index: 30; display: flex; box-sizing: border-box; background: #05090d99;
  padding: max(10px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) max(10px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
}
.card {
  container-type: inline-size; margin: auto; width: 100%; max-width: 760px; max-height: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px;
  padding: 14px 16px; border: 1px solid #2c3d4e; border-radius: 14px; background: #111b25; color: #eef3f7; font: 15px/1.35 system-ui, sans-serif;
}
header, footer { display: flex; align-items: center; gap: 10px; }
h2 { flex: 1; min-width: 0; margin: 0; font-size: 19px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
h3 { margin: 10px 0 4px; font-size: 14px; color: #a9bac9; }
footer span { flex: 1; color: #a9bac9; font-size: 13px; }
button { min-height: 40px; padding: 0 14px; border: 1px solid #2c3d4e; border-radius: 10px; background: #17222e; color: inherit; font: inherit; cursor: pointer; }
button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
.tabs { display: flex; gap: 4px; flex: none; }
.tabs [aria-selected='true'] { border-color: #6fd0ff; background: #6fd0ff22; }
.x { min-width: 40px; padding: 0; font-size: 22px; line-height: 1; }
.scroll { min-height: 0; overflow: auto; }
.drawn { max-width: 640px; margin: 0 auto; }
.drawn :deep(svg) { width: 100%; max-height: max(380px, calc(100dvh - 170px)); }
dl { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 20px; margin: 0; }
dl div { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px; padding: 0 8px; border-radius: 8px; }
dl .hot { background: #3ecf8e33; }
dt { color: #c3d0db; }
dd { margin: 0; text-align: right; font-weight: 600; }
kbd { display: inline-block; min-width: 30px; margin: 0; padding: 2px 8px; box-sizing: border-box; border: 1px solid #5c6b7a; border-radius: 6px; font: 600 13px ui-monospace, monospace; text-align: center; }
/* The drawing's words are too small to read there: the list instead. */
.if-small { display: none; }
@container (max-width: 480px) {
  .drawn { display: none; }
  .if-small { display: grid; }
}
@media (max-height: 460px) {
  .card { gap: 6px; padding: 8px 12px; }
}
@container (max-width: 400px) { dl { grid-template-columns: 1fr; } }
</style>
