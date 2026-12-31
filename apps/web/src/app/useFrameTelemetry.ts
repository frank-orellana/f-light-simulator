// Frame-rate telemetry reporting, and the automatic graphics preset: lowered when the game is slow, raised when there is room.
import type { Ref } from 'vue';
import { presetBack, raisedPreset, raiseFailed, RAISE_SECONDS, withFailed, type FrameWork, type PresetTrials } from '@f-light/core/autoPreset';
import type { Profile } from '@f-light/core/profile';
import type { FlightSession } from '@f-light/core/session';
import { frameRateVerdict, heldAt30, lowerPreset, presetOf, withPreset, type GraphicsPreset, type GraphicsSettings } from '@f-light/core/settings';
import type { Heat } from '../platform/androidApp';
import { deviceMemory, prefersTouch } from '../platform/device';
import { countArrived, downloads } from '../platform/downloads';
import { reportAsyncError } from '../platform/errors';
import { createFrameStats } from '../platform/frameStats';
import { loadTrials, saveTrials } from '../platform/presetTrials';
import { browserSummary, keepReport, track } from '../platform/telemetry';
import { createViewCosts } from '../platform/viewCosts';
import type { Renderer } from '../render/scene';
import type { enterVr } from '../render/xr';
import { t } from '../i18n';

const KEEP_EVERY = import.meta.env.DEV ? 10 : 120;
const MIN_REPORT = 10; // shorter stretches say little
const SLOW_FPS = 40;
/** In VR the rate to keep is the headset's: lowered under this share of it (65 at 72 Hz), not below Medium. */
const VR_SLOW_SHARE = 0.9;
/** Seconds not counted after the settings change: building the scenery again stutters. */
export const SETTLE_SECONDS = 5;
/** Nor these after a flight starts: its scenery, shaders and aircraft still come in. */
export const START_SECONDS = 15;

export interface FrameTelemetryDeps {
  profile: Ref<Profile>;
  session: FlightSession;
  previewSlug: Ref<string>;
  previewTelemetry: Ref<boolean>;
  getRenderer: () => Renderer | undefined;
  /** A lesson's view is going dark or clearing: building the scenery again would make it stutter. */
  fading: () => boolean;
  getVr: () => Awaited<ReturnType<typeof enterVr>> | null;
  takeHottest: (ended: boolean) => Heat;
  applyGraphics: (graphics: GraphicsSettings) => Promise<void>;
  showHint: (text: string, ms?: number) => void;
}

export function useFrameTelemetry(deps: FrameTelemetryDeps) {
  let keptAt = 0; // seconds of the flight in the report last kept
  let settling = 0;
  /** The settings and frame rate before the preset was last lowered, till its effect is known. */
  let lowered: { from: GraphicsSettings; fps: number; trials: PresetTrials } | undefined;
  let held = false; // the device holds the frame rate at 30: no lower preset helps
  const recentFps: number[] = [];
  const recentWork: FrameWork[] = [];
  /** A step up for the next flight's loading screen: in flight, the new scenery and shaders would make it stutter. */
  let planned: { from: GraphicsPreset; to: GraphicsPreset; trials: PresetTrials } | undefined;
  let changed = ''; // what the player is told of it, once that flight is in view
  let trials: PresetTrials | undefined;
  const gpu = () => deps.getRenderer()?.info().gpu ?? '';
  const getTrials = () => trials ??= loadTrials(gpu());
  function remember(next: PresetTrials) {
    trials = next;
    saveTrials(gpu(), next);
  }

  const frameStats = createFrameStats(checkFrameRate);
  const viewCosts = createViewCosts();

  /** The flight's report: ended with it, or only kept while it goes on. */
  function reportFrames(ended = true) {
    if (deps.previewSlug.value && !deps.previewTelemetry.value) return;
    const totals = ended ? frameStats.take() : frameStats.totals();
    const views = ended ? viewCosts.take() : viewCosts.totals();
    keptAt = ended ? 0 : frameStats.seconds;
    const { battery, near } = deps.takeHottest(ended);
    const heat = battery === undefined && near === undefined ? undefined : { battery, near: near && Number(near.toFixed(2)) };
    if (ended) keepReport(null);
    const renderer = deps.getRenderer();
    if (!totals || totals.seconds < MIN_REPORT || !renderer) return;
    countArrived();
    const g = deps.profile.value.graphics;
    // In VR: the headset's frames, both eyes' pixels.
    const layer = deps.getVr()?.session.renderState.baseLayer;
    const drawn = layer ? { width: layer.framebufferWidth, height: layer.framebufferHeight, xr: true } : {};
    (ended ? track : keepReport)({
      type: 'performance', ...totals, ...renderer.info(), ...drawn, preset: presetOf(g), autoPreset: g.autoPreset,
      browser: browserSummary(), cores: navigator.hardwareConcurrency || undefined, memory: deviceMemory(),
      aircraft: deps.profile.value.flight.aircraft, map: deps.session.map.id, shadows: g.shadows, scenery: g.scenery, views,
      page: Math.round(performance.now() / 1000), heat,
      downloads: ended ? downloads.take() : downloads.totals(),
    });
  }

  function checkFrameRate(fps: number) {
    if (deps.previewSlug.value) return;
    if (changed) deps.showHint(changed, 4000);
    changed = '';
    if (settling > 0) {
      settling--;
      return;
    }
    recentFps.push(fps);
    if (recentFps.length > RAISE_SECONDS) recentFps.shift();
    const cost = deps.getRenderer()?.cost(); // a frame's script a second is sample enough; the graphics card's is a second's average
    if (cost) recentWork.push({ cpu: cost.cpu, gpu: cost.gpu });
    if (recentWork.length > RAISE_SECONDS) recentWork.shift();
    const g = deps.profile.value.graphics;
    // With a frame-rate limit, slow is what the player asked for.
    if (!g.autoPreset || g.fpsLimit || deps.fading()) return;
    const vr = deps.getVr();
    const verdict = frameRateVerdict(recentFps, vr ? VR_SLOW_SHARE * (vr.session.frameRate ?? 72) : SLOW_FPS);
    if (!verdict) return;
    const { average } = verdict;
    const before = lowered;
    lowered = undefined;
    if (before && heldAt30(before.fps, average)) {
      held = true;
      remember(before.trials); // it was not the preset
      deps.applyGraphics(before.from).catch(reportAsyncError);
      deps.showHint(t.graphics.heldAt30(t.graphics.presets[presetOf(before.from) as GraphicsPreset]), 4000);
      return;
    }
    if (held && average >= 28) return;
    if (!verdict.slow) {
      if (!vr) planChange(g);
      return;
    }
    const lower = lowerPreset(g);
    // In VR, Low looks too poor to fly (Frank, 2026-12-18): Medium is the floor there.
    if (!lower || (vr && lower === 'low')) return;
    planned = undefined;
    lowered = { from: g, fps: average, trials: getTrials() };
    if (!vr) remember(withFailed(getTrials(), presetOf(g) as GraphicsPreset)); // VR has its own preset, and draws two eyes
    deps.applyGraphics(withPreset(g, lower, true, prefersTouch())).catch(reportAsyncError);
    deps.showHint(t.graphics.lowered(t.graphics.presets[lower]), 4000);
  }

  /** Not too slow to fly, so any change waits for the next flight: room for the next preset, or a raised one that does not keep up. */
  function planChange(g: GraphicsSettings) {
    const from = presetOf(g);
    if (from === 'custom') return;
    if (raiseFailed(g, recentFps, getTrials())) remember(withFailed(getTrials(), from));
    if (recentFps.length < RAISE_SECONDS) return;
    const raised = raisedPreset(g, recentFps, recentWork, getTrials(), window.devicePixelRatio || 1);
    planned = raised && { from, to: raised.preset, trials: raised.trials };
  }

  /** What earlier flights showed of the preset, applied behind this one's loading screen (with a renderer up). Whether it changed. */
  async function applyPlanned(): Promise<boolean> {
    const g = deps.profile.value.graphics, plan = planned;
    planned = undefined;
    if (!g.autoPreset || g.fpsLimit || deps.getVr()) return false;
    const back = presetBack(g, getTrials()); // also from a visit that ended before another flight
    const to = back ?? (plan?.from === presetOf(g) ? plan.to : undefined);
    if (!to) return false;
    if (plan && !back) remember(plan.trials);
    changed = (back ? t.graphics.lowered : t.graphics.raised)(t.graphics.presets[to]);
    await deps.applyGraphics(withPreset(g, to, true, prefersTouch()));
    return true;
  }

  // Registered before telemetry's own listener (setTelemetryEnabled, after the profile loads),
  // so the report is queued before the queue is sent.
  const onVisibility = () => { if (document.hidden) reportFrames(); };
  document.addEventListener('visibilitychange', onVisibility);

  function resetSettling(seconds: number, clearRecent = true) {
    if (clearRecent) recentFps.length = recentWork.length = 0;
    settling = seconds;
  }

  function maybeKeepReport() {
    if (frameStats.seconds - keptAt >= KEEP_EVERY) reportFrames(false);
  }

  return {
    frameStats,
    viewCosts,
    recentFps,
    reportFrames,
    onVisibility,
    resetSettling,
    applyPlanned,
    maybeKeepReport,
  };
}
