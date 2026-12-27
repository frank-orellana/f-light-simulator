import { onScopeDispose, watch, type Ref } from 'vue';

/**
 * Where a card at the top of the screen (a mission's, a lesson's) ends, as the style variable
 * --card-bottom on the page (px from the top; unset without one): what is drawn at the top keeps
 * below it, the flight data on an upright phone, the hints and warnings on any screen.
 */
export function useCardSpace(card: Ref<HTMLElement | null>) {
  const style = document.documentElement.style, clear = () => style.removeProperty('--card-bottom');
  // Its own height only: where it stands does not change with its text.
  const observer = new ResizeObserver(() => {
    // Laid-out pixels, not drawn ones: FPV goggles draw it at half the size (EyeViews.vue).
    if (card.value) style.setProperty('--card-bottom', `${card.value.offsetTop + card.value.offsetHeight}px`);
  });
  watch(card, (el) => {
    observer.disconnect();
    if (el) observer.observe(el);
    else clear();
  }, { flush: 'post' });
  onScopeDispose(() => { observer.disconnect(); clear(); });
}
