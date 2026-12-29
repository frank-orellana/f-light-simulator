// Frame-rate telemetry reporting and automatic graphics preset lowering (extracted from App.vue).
import type { Ref } from 'vue';
import type { Profile } from '@f-light/core/profile';
import type { FlightSession } from '@f-light/core/session';
import { FRAME_RATE_SECONDS, frameRateVerdict, heldAt30, lowerPreset, presetOf, withPreset, type GraphicsPreset, type GraphicsSettings } from '@f-light/core/settings';
import type { Heat } from '../platform/androidApp';
import { deviceMemory } from '../platform/device';
import { reportAsyncError } from '../platform/errors';
import { createFrameStats } from '../platform/frameStats';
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
  let lowered: { from: GraphicsSettings; fps: number } | undefined;
  let held = false; // the device holds the frame rate at 30: no lower preset helps
  const recentFps: number[] = [];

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
    const g = deps.profile.value.graphics;
    // In VR: the headset's frames, both eyes' pixels.
    const layer = deps.getVr()?.session.renderState.baseLayer;
    const drawn = layer ? { width: layer.framebufferWidth, height: layer.framebufferHeight, xr: true } : {};
    (ended ? track : keepReport)({
      type: 'performance', ...totals, ...renderer.info(), ...drawn, preset: presetOf(g), autoPreset: g.autoPreset,
      browser: browserSummary(), cores: navigator.hardwareConcurrency || undefined, memory: deviceMemory(),
      aircraft: deps.profile.value.flight.aircraft, map: deps.session.map.id, shadows: g.shadows, scenery: g.scenery, views,
      page: Math.round(performance.now() / 1000), heat,
    });
  }

  function checkFrameRate(fps: number) {
    if (deps.previewSlug.value) return;
    if (settling > 0) {
      settling--;
      return;
    }
    recentFps.push(fps);
    if (recentFps.length > FRAME_RATE_SECONDS) recentFps.shift();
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
      deps.applyGraphics(before.from).catch(reportAsyncError);
      deps.showHint(t.graphics.heldAt30(t.graphics.presets[presetOf(before.from) as GraphicsPreset]), 4000);
      return;
    }
    if (!verdict.slow || (held && average >= 28)) return;
    const lower = lowerPreset(g);
    // In VR, Low looks too poor to fly (Frank, 2026-12-18): Medium is the floor there.
    if (!lower || (vr && lower === 'low')) return;
    lowered = { from: g, fps: average };
    deps.applyGraphics(withPreset(g, lower, true)).catch(reportAsyncError);
    deps.showHint(t.graphics.lowered(t.graphics.presets[lower]), 4000);
  }

  // Registered before telemetry's own listener (setTelemetryEnabled, after the profile loads),
  // so the report is queued before the queue is sent.
  const onVisibility = () => { if (document.hidden) reportFrames(); };
  document.addEventListener('visibilitychange', onVisibility);

  function resetSettling(seconds: number, clearRecent = true) {
    if (clearRecent) recentFps.length = 0;
    settling = seconds;
  }

  function clearLowered() {
    lowered = undefined;
    held = false;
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
    clearLowered,
    maybeKeepReport,
  };
}
