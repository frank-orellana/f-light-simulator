// Goggles mode, view toasts/hints, look-around, and zoom/drag gestures (extracted from App.vue).
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { dragAim, isAhead, lookAhead, stepLook, turnLook } from '@f-light/core/look';
import type { Profile } from '@f-light/core/profile';
import { FOV_RANGE, type GraphicsSettings } from '@f-light/core/settings';
import { signedDegrees, t } from '../i18n';
import type { ConnectedPad } from '../input/gamepad';
import { reportAsyncError } from '../platform/errors';
import { tapWhileHolding } from '../platform/tapWhileHolding';
import { createViewGestures } from '../platform/zoom';
import type { Renderer, View } from '../render/scene';
import { canFullscreen, fullLandscape, fullscreen } from '../ui/fullscreen';
import type { GogglesNeed } from '../ui/GogglesBell.vue';
import { status } from '../ui/live';
import { useMedia } from '../ui/osd/layout';

/** In the goggles' view the buttons show for a while after a tap. */
const BUTTONS_MS = 5000;
/** A finger or the mouse dragged across the short side of the screen turns the view this far, rad. */
const DRAG_TURN = 2.2;

export interface ViewControlsDeps {
  profile: Ref<Profile>;
  view: Ref<View>;
  speed: Ref<number>;
  flying: Ref<boolean>;
  flownFpv: () => boolean;
  pad: Ref<ConnectedPad | undefined>;
  onComputer: Ref<boolean>;
  inVr: () => boolean;
  previewSlug: () => string;
  gogglesBlocked: () => boolean;
  canGesture: () => boolean;
  getRenderer: () => Renderer | undefined;
  save: () => void;
}

export function useViewControls(deps: ViewControlsDeps) {
  // Looking around (core look.ts): the look controls turn the view; left alone it goes back to
  // straight ahead after a moment, and at once with Reset view, another view or a reset.
  let viewLook = lookAhead();
  let lookHeld = false; // by a finger on the view: it stays where that puts it

  function recentreView() {
    viewLook = lookAhead();
    const renderer = deps.getRenderer();
    renderer?.setLook(viewLook);
    if (deps.inVr()) renderer?.recentreVr(); // in the headset: back to the seat, straight ahead
  }
  watch(deps.view, recentreView);

  function stepViewLook(side: number, up: number, elapsed: number) {
    if (!lookHeld && (side || up || !isAhead(viewLook))) {
      // At real speed, not the sim's: fast forward does not spin the head.
      // The RC view's lens may be a few degrees: there the turn goes by it. A headset's takes no look.
      const lens = deps.view.value === 'ground' && !deps.inVr() ? deps.getRenderer()?.aim().fov : undefined;
      viewLook = stepLook(viewLook, side, up, Math.min(elapsed, 0.1), deps.profile.value.lookMode, lens);
      deps.getRenderer()?.setLook(viewLook);
    }
  }

  // FPV goggles, or a headset with the phone in it (render/goggles.ts): the view twice, side by side. On a phone nobody can touch
  // the screen then, so it wants a controller, and the whole screen on its side; until it has them the flight looks as ever,
  // and a bell says what is missing. What needs a tap (menus, results, a checklist) shows as ever too.
  const upright = useMedia('(orientation: portrait)');
  const gogglesNeed = computed<GogglesNeed | undefined>(() => {
    if (deps.profile.value.graphics.goggles === 'off' || deps.inVr() || deps.onComputer.value) return undefined;
    if (!deps.pad.value) return 'controller';
    if (upright.value) return 'landscape';
    return canFullscreen && !fullscreen.value ? 'fullscreen' : undefined;
  });
  const gogglesOn = computed(() => deps.profile.value.graphics.goggles !== 'off' && !gogglesNeed.value && !deps.inVr()
    && deps.flying.value && !deps.previewSlug() && !deps.gogglesBlocked());
  /** The settings as drawn now: without the goggles while they wait. */
  const drawnGraphics = computed<GraphicsSettings>(() => (gogglesOn.value ? deps.profile.value.graphics : { ...deps.profile.value.graphics, goggles: 'off' }));
  /** Full screen and on its side, if it can fly in the goggles' view: a tap or a key asked for it. */
  function toGoggles() {
    if (deps.pad.value || deps.onComputer.value) fullLandscape().catch(reportAsyncError);
  }

  const buttonsUp = ref(false);
  let hideButtons: ReturnType<typeof setTimeout> | undefined;
  function showButtons() {
    if (!gogglesOn.value) return;
    buttonsUp.value = true;
    clearTimeout(hideButtons);
    hideButtons = setTimeout(() => { buttonsUp.value = false; }, BUTTONS_MS);
  }
  onBeforeUnmount(tapWhileHolding());
  addEventListener('pointerdown', showButtons);
  const buttonsShown = computed(() => !gogglesOn.value || buttonsUp.value);
  watch(buttonsShown, (shown) => { document.documentElement.classList.toggle('no-buttons', !shown); }); // the bug report's tab is no part of this app

  // Zooming with a pinch or Ctrl + wheel changes the current view's field-of-view setting.
  const hint = ref(''); // a short message over the view
  let zoomRaw: number | undefined; // unrounded value during a gesture, so small steps add up
  let hideHint: ReturnType<typeof setTimeout> | undefined;
  let gestures: ReturnType<typeof createViewGestures> | undefined;

  function showHint(text: string, ms = 1200) {
    hint.value = text;
    clearTimeout(hideHint);
    hideHint = setTimeout(() => { hint.value = ''; }, ms);
  }
  // In flight, a short toast names the view or time speed just picked (the quick buttons show icons only).
  watch(deps.view, (v) => { if (deps.flying.value) showHint(t.inGame.viewToast(t.views[deps.flownFpv() && v === 'cockpit' ? 'fpv' : v])); });
  // The flight mode switch, as a radio announces it, so it never changes how the aircraft flies unseen.
  watch(() => [status.assist, status.assistBySwitch] as const, ([level, bySwitch]) => {
    if (deps.flying.value && bySwitch && level) showHint(t.osd.switchCall(t.assists[level].name), 2500);
  });
  watch(deps.speed, (x) => { if (deps.flying.value) showHint(t.inGame.speedToast(`${x}×`)); });

  function zoomBy(degrees: number) {
    const current = deps.view.value;
    const fov = deps.profile.value.graphics.fov;
    zoomRaw = Math.max(-FOV_RANGE, Math.min(FOV_RANGE, (zoomRaw ?? fov[current]) + degrees));
    fov[current] = Math.round(zoomRaw);
    // The angle itself, not only the change: zooming out always makes it larger.
    const renderer = deps.getRenderer();
    const angle = renderer?.fieldOfView(current, fov[current]) ?? 0;
    // The ground view's own angle follows the aircraft's distance, and the setting scales it: its
    // change is what that comes to now. Its long lens is a few degrees: tenths there.
    const own = current === 'ground' ? renderer?.fieldOfView(current, 0) ?? 0 : angle - fov[current];
    const places = current === 'ground' && Math.min(angle, own) < 10 ? 1 : 0;
    const change = Number((Number(angle.toFixed(places)) - Number(own.toFixed(places))).toFixed(places));
    const name = t.views[deps.flownFpv() && current === 'cockpit' ? 'fpv' : current];
    showHint(t.zoomHint(name, t.graphics.degrees(angle.toFixed(places)), signedDegrees(current === 'ground' ? change : fov[current])));
  }
  /** -1 while a drag turns the other way: in the chase view, one begun on the aircraft's near side (core orbitSign). */
  let dragSign = 1;
  function grabLook(x: number, y: number) {
    dragSign = deps.view.value === 'chase' ? deps.getRenderer()?.orbitSign(x, y) ?? 1 : 1;
  }
  /** The picture goes along with the finger or the mouse: dragged left, the view turns right. */
  function dragLook(x: number, y: number) {
    const renderer = deps.getRenderer();
    if (!deps.flying.value || !renderer) return;
    lookHeld = true;
    const turn = DRAG_TURN / Math.min(innerWidth, innerHeight);
    let by = { right: -x * turn * dragSign, up: y * turn };
    if (deps.view.value === 'ground') { // its lens may be a few degrees: by the picture, not the screen's size
      const { fov, pitch } = renderer.aim();
      by = dragAim(x, y, fov, innerHeight, pitch);
    }
    viewLook = turnLook(viewLook, by.right, by.up);
    renderer.setLook(viewLook);
  }
  function zoomDone() {
    zoomRaw = undefined;
    deps.save();
  }

  function attachGestures() {
    gestures = createViewGestures(deps.canGesture, zoomBy, zoomDone, grabLook, dragLook, () => { lookHeld = false; });
  }

  onBeforeUnmount(() => {
    removeEventListener('pointerdown', showButtons);
    clearTimeout(hideButtons);
    clearTimeout(hideHint);
    gestures?.dispose();
  });

  return {
    recentreView,
    stepViewLook,
    gogglesNeed,
    gogglesOn,
    drawnGraphics,
    toGoggles,
    buttonsShown,
    hint,
    showHint,
    attachGestures,
  };
}
