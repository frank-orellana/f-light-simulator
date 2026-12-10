import { ref } from 'vue';

/** Full screen, where the browser allows it (not on iPhones). */
export const canFullscreen = document.fullscreenEnabled;
export const fullscreen = ref(false);
document.addEventListener('fullscreenchange', () => { fullscreen.value = document.fullscreenElement !== null; });
export function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => { /* refused: stays as it is */ });
}
