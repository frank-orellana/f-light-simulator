// The pilot's stick mode, for the OSD's stick display.
// App keeps it in step with the profile, like keyHints.
import { ref } from 'vue';
import { DEFAULT_STICK_MODE, type StickMode } from '@f-light/core/input';

export const stickMode = ref<StickMode>(DEFAULT_STICK_MODE);
