<script setup lang="ts">
// A control's ? help in controller setup: what it does and the usual choice on this type of
// controller (docs/CONTROLLERS.md, Suggestions).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { CONTROL_NAMES, type InputName } from '@f-light/core/input';
import type { ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';
import { vWindow } from './windows';

const props = defineProps<{ name: InputName; type: ControllerType }>();
const emit = defineEmits<{ assign: []; close: [] }>();

const isStick = (n: InputName): n is (typeof CONTROL_NAMES)[number] => (CONTROL_NAMES as string[]).includes(n);
const title = computed(() => (isStick(props.name) ? t.controls[props.name] : t.auxControls[props.name]));
const usual = computed(() => {
  const choice = (t.guided.usualBy[props.type] as Partial<Record<InputName, string>>)[props.name];
  return choice ? t.guided.usual(choice) : t.setupScreen.optional;
});

const ok = ref<HTMLButtonElement>();
// Escape closes this dialog only, not the setup under it.
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); emit('close'); } };
onMounted(() => { ok.value?.focus(); addEventListener('keydown', onKey, true); });
onBeforeUnmount(() => removeEventListener('keydown', onKey, true));
</script>

<template>
  <div class="veil" @click.self="emit('close')">
    <div class="dlg" role="dialog" v-window aria-labelledby="control-help-title">
      <h2 id="control-help-title">{{ title }}</h2>
      <div>{{ t.setupScreen.does[name] }}</div>
      <div class="usual">{{ usual }}</div>
      <div class="acts">
        <button @click="emit('assign')">{{ t.assign }}</button>
        <button ref="ok" class="light" @click="emit('close')">{{ t.setupScreen.gotIt }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.veil { position: absolute; inset: 0; z-index: 1; background: #05090db3; display: flex; padding: 10px; box-sizing: border-box; overflow: auto; }
.dlg {
  margin: auto; width: 100%; max-width: 380px; box-sizing: border-box; display: grid; gap: 10px; padding: 16px;
  background: #111b25; border: 1px solid #2c3d4e; border-radius: 14px; line-height: 1.4;
}
h2 { margin: 0; font-size: 22px; }
.usual { color: #8be3a1; }
.acts { display: flex; gap: 8px; justify-content: flex-end; }
.light { background: #eef3f7 !important; color: #0d141c !important; }
</style>
