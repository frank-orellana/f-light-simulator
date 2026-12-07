// The stick mode the OSD draws sticks in: that of the controller in use, else the touch sticks.
// App keeps it in step with the profile, like keyHints.
import { ref } from 'vue';
import { DEFAULT_STICK_MODE, type StickMode } from '@f-light/core/input';

export const stickMode = ref<StickMode>(DEFAULT_STICK_MODE);
