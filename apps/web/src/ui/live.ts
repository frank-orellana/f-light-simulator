import { reactive, shallowRef } from 'vue';
import type { Controls } from '@f-light/core/input';

// Values that change every frame. Read them only in small display components: a template
// that reads them re-renders every frame, which makes open <select> menus flicker.
export const raw = shallowRef<number[]>([]);
export const controls = reactive<Controls>({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });
export const status = reactive({ height: 0, speed: 0, crashed: false });
