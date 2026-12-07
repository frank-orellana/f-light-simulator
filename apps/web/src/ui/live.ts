import { reactive, shallowRef } from 'vue';
import type { Controls } from '@f-light/core/input';
import type { Quat } from '@f-light/core/math';

// Values that change every frame. Read them only in small display components: a template
// that reads them re-renders every frame, which makes open <select> menus flicker.
export const raw = shallowRef<number[]>([]);
export const controls = reactive<Controls>({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });
export const status = reactive({
  height: 0, speed: 0, crashed: false,
  orientation: [0, 0, 0, 1] as Quat,
  fps: 0, // frames drawn per second, smoothed
  resetIn: 0, // whole seconds until the automatic reset after a crash
});
