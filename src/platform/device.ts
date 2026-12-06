/** True when the main pointer is a finger. Feature detection, not user-agent sniffing. */
export const prefersTouch = () =>
  navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
