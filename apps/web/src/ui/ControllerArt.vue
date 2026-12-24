<script setup lang="ts">
// The player's type of controller, drawn simply, with the part to move highlighted and moving
// as the controls do (docs/design/source/Guided.dc.html). Placeholder drawings.
import { computed } from 'vue';
import { sticksFor, toStick, type ControlName, type Controls, type StickMode } from '@f-light/core/input';
import type { ControllerType } from '@f-light/core/profile';
import { t } from '../i18n';

/** hot: the control asked for. all: every part at once (the full-range step). */
const props = defineProps<{
  type: ControllerType; mode: StickMode; controls: Controls; hot?: ControlName | null; all?: boolean;
}>();

const ON = '#ff8a3d', OFF = '#cfd8de', ALL = '#6fd0ff';
const r = (n: number) => Math.round(n * 10) / 10;

const art = computed(() => {
  const c = props.controls;
  const col = (...names: ControlName[]) => (props.all ? ALL : names.includes(props.hot!) ? ON : OFF);
  const o = { t1: '', t2: '', t3: '', t4: '', t5: '', c1: OFF, c2: OFF, c3: OFF, c4: OFF, c5: OFF, lever: '' };
  if (props.type === 'radio' || props.type === 'gamepad') {
    const radio = props.type === 'radio';
    const cx = radio ? [70, 170] : [68, 150], cy = radio ? [74, 74] : [62, 90], R = radio ? 16 : 10;
    sticksFor(props.mode).forEach((axes, n) => {
      const { x, y } = toStick(axes, c);
      o[n ? 't2' : 't1'] = `translate(${r(cx[n] + x * R)} ${r(cy[n] - y * R)})`;
      o[n ? 'c2' : 'c1'] = col(axes.x, axes.y);
    });
  } else if (props.type === 'flightstick') {
    const dx = c.roll * 14, dy = c.pitch * 14, slider = 22 - c.throttle * 44;
    o.t1 = `translate(${r(dx)} ${r(dy)})`;
    o.t2 = `rotate(${r(c.yaw * 30)} 90 48)`;
    o.t3 = `translate(0 ${r(slider + 22)})`;
    o.lever = `M90 118L${r(90 + dx)} ${r(60 + dy)}`;
    o.c1 = col('roll', 'pitch'); o.c2 = col('yaw'); o.c3 = col('throttle');
  } else if (props.type === 'yoke') {
    const pedal = c.yaw * 8;
    o.t1 = `rotate(${r(c.roll * 35)} 120 54)`;
    o.t2 = `translate(0 ${r(c.pitch * 12)})`;
    o.t3 = `translate(0 ${r(42 - c.throttle * 40)})`;
    o.t4 = `translate(0 ${r(pedal)})`; o.t5 = `translate(0 ${r(-pedal)})`;
    o.c1 = col('roll', 'pitch'); o.c3 = col('throttle'); o.c4 = col('yaw');
  } else {
    o.t1 = `rotate(${r(c.roll * 60)} 76 62)`;
    o.t2 = `translate(0 ${r(c.throttle * 16)})`;
    o.t3 = `translate(0 ${r(Math.max(0, c.yaw) * 14)})`;
    o.t4 = `translate(0 ${r(Math.max(0, -c.yaw) * 14)})`;
    o.c1 = col('roll'); o.c2 = col('throttle'); o.c3 = col('yaw'); o.c4 = col('yaw'); o.c5 = col('pitch');
  }
  return o;
});
const label = computed(() => t.guided.artLabel(t.controllerKinds[props.type]));
</script>

<template>
  <svg
    class="pic" viewBox="0 0 240 150" fill="none" stroke="#2c3d4e" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" role="img" :aria-label="label"
  >
    <g v-if="type === 'radio'">
      <rect x="16" y="26" width="208" height="96" rx="18" fill="#17222e" />
      <circle cx="70" cy="74" r="27" fill="#101a24" /><circle cx="170" cy="74" r="27" fill="#101a24" />
      <path d="M98 14v12M142 14v12M105 44h30" stroke-width="3" />
      <circle r="9" :fill="art.c1" stroke="none" :transform="art.t1" />
      <circle r="9" :fill="art.c2" stroke="none" :transform="art.t2" />
    </g>
    <g v-else-if="type === 'gamepad'">
      <path d="M32 46Q32 26 58 26H182Q208 26 208 46L220 108Q224 128 204 128Q188 128 180 110L172 102H68L60 110Q52 128 36 128Q16 128 20 108Z" fill="#17222e" />
      <circle cx="68" cy="62" r="19" fill="#101a24" /><circle cx="150" cy="90" r="19" fill="#101a24" />
      <path d="M96 82h14M103 75v14" stroke-width="4" />
      <circle cx="170" cy="56" r="5" fill="#2c3d4e" /><circle cx="186" cy="68" r="5" fill="#2c3d4e" />
      <circle cx="170" cy="80" r="5" fill="#2c3d4e" /><circle cx="154" cy="68" r="5" fill="#2c3d4e" />
      <circle r="10" :fill="art.c1" stroke="none" :transform="art.t1" />
      <circle r="10" :fill="art.c2" stroke="none" :transform="art.t2" />
    </g>
    <g v-else-if="type === 'flightstick'">
      <ellipse cx="90" cy="124" rx="56" ry="14" fill="#17222e" />
      <circle cx="48" cy="124" r="4" fill="#2c3d4e" /><circle cx="132" cy="124" r="4" fill="#2c3d4e" />
      <path :d="art.lever" stroke="#6d7f90" stroke-width="10" />
      <g :transform="art.t1">
        <ellipse cx="90" cy="48" rx="19" ry="25" :fill="art.c1" stroke="none" />
        <g :transform="art.t2">
          <path d="M78 48H102" stroke="#0d141c" stroke-width="6" />
          <path d="M102 48l-6-5M102 48l-6 5" :stroke="art.c2" stroke-width="3" />
        </g>
      </g>
      <rect x="176" y="22" width="14" height="100" rx="7" fill="#101a24" />
      <rect x="170" y="-4" width="26" height="16" rx="5" :fill="art.c3" stroke="none" :transform="art.t3" />
      <circle cx="214" cy="40" r="5" fill="#2c3d4e" /><circle cx="214" cy="60" r="5" fill="#2c3d4e" />
    </g>
    <g v-else-if="type === 'yoke'">
      <rect x="112" y="64" width="16" height="64" fill="#17222e" />
      <g :transform="art.t2"><g :transform="art.t1">
        <path d="M70 40H88V52H152V40H170V68H70Z" fill="#17222e" :stroke="art.c1" />
        <circle cx="70" cy="40" r="9" :fill="art.c1" stroke="none" /><circle cx="170" cy="40" r="9" :fill="art.c1" stroke="none" />
      </g></g>
      <rect x="196" y="22" width="12" height="96" rx="6" fill="#101a24" />
      <rect x="192" y="0" width="20" height="14" rx="4" :fill="art.c3" stroke="none" :transform="art.t3" />
      <rect x="20" y="108" width="26" height="12" rx="4" :fill="art.c4" stroke="none" :transform="art.t4" />
      <rect x="52" y="108" width="26" height="12" rx="4" :fill="art.c4" stroke="none" :transform="art.t5" />
    </g>
    <g v-else>
      <g :transform="art.t1">
        <circle cx="76" cy="62" r="40" fill="#17222e" :stroke="art.c1" stroke-width="7" />
        <path d="M76 62V102M76 62L42 48M76 62L110 48" stroke-width="5" />
        <circle cx="76" cy="62" r="7" :fill="art.c1" stroke="none" />
      </g>
      <rect x="40" y="108" width="14" height="22" rx="4" :fill="art.c5" stroke="none" />
      <rect x="98" y="108" width="14" height="22" rx="4" :fill="art.c5" stroke="none" />
      <rect x="150" y="48" width="20" height="62" rx="6" :fill="art.c3" stroke="none" :transform="art.t3" />
      <rect x="178" y="48" width="20" height="62" rx="6" :fill="art.c4" stroke="none" :transform="art.t4" />
      <rect x="206" y="48" width="20" height="62" rx="6" :fill="art.c2" stroke="none" :transform="art.t2" />
    </g>
  </svg>
</template>

<style scoped>
/* Not .art: the guided calibration styles its own .art, which would reach this root too. */
.pic { height: var(--art, 30cqh); width: auto; aspect-ratio: 240 / 150; flex: none; max-width: 100%; }
</style>
