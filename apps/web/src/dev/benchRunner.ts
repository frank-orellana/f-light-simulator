// The page round the benchmark on a phone or a headset (docs/PERFORMANCE.md), opened with
// ?bench=all (the bench server's /b). It runs the benchmark (bench.ts) in a frame, a new one for
// each preset so each starts from nothing, first in full screen as people fly, then in the
// browser's window. The page itself stays, so one tap is enough for the full screen and to keep
// the screen on. Each preset is sent to the computer as soon as it is done; opened again after
// the browser closed it, it goes on with what is left.
// &presets=low,high and &runs=window do fewer (the start page says which).
import { reportAsyncError } from '../platform/errors';
import NoSleep from 'nosleep.js';
import { isSelfContained } from '@f-light/core/maps';
import { GRAPHICS_PRESETS } from '@f-light/core/settings';
import { setLanguage, t } from '../i18n';
import type { BenchMessage, BenchReport } from './bench';
import { STUCK_MS, stuckError, type Where } from './benchStuck';
import { sendPerf } from './sendPerf';

/** full: every scene, and what each layer of it costs. window: the same scenes, quicker. */
const RUNS = ['full', 'window'] as const;
type RunKind = typeof RUNS[number];
interface Run { screen: RunKind; preset: string }
/** Kept in the browser, to go on after it closed the page. */
interface Session { version: string; id: string; name: string; done: string[]; at: number }

const KEY = 'f-light-bench', RESUME_MS = 3 * 3600_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const idOf = (run: Run) => `${run.screen} ${run.preset}`;

function load(): Session | undefined {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '') as Session;
  } catch {
    return undefined;
  }
}
const save = (session: Session) => localStorage.setItem(KEY, JSON.stringify({ ...session, at: Date.now() }));

/**
 * Keeps the screen on. The browsers' wake lock needs HTTPS, which the bench server does not
 * have: there, a playing video does it. The video is nosleep.js's, with sound (silence), as
 * Chrome wants; not its player, which jumps about in it several times a second, and stops.
 */
export function keepAwake() {
  interface Lock { released: boolean; release(): Promise<void> }
  const { wakeLock } = navigator as { wakeLock?: { request(type: 'screen'): Promise<Lock> } };
  let lock: Lock | undefined, video: HTMLVideoElement | undefined, stopped = false;
  if (!wakeLock) {
    const { noSleepVideo } = new NoSleep() as unknown as { noSleepVideo: HTMLVideoElement };
    // As large as the page, or Chrome does not count it; the game covers it.
    video = element('video', 'position:fixed;inset:0;width:100%;height:100%;z-index:0');
    video.append(...Array.from(noSleepVideo.children));
    video.loop = video.playsInline = true;
    video.addEventListener('pause', () => { if (!stopped) start(); });
    document.body.append(video);
  }
  const start = () => {
    if (document.hidden) return;
    if (video) void video.play().catch(() => { /* on() says so */ });
    else void wakeLock!.request('screen').then((got) => { lock = got; }, () => { /* on() says so */ });
  };
  const back = () => start(); // the browser drops both while the page is away
  document.addEventListener('visibilitychange', back);
  start();
  return {
    on: () => (video ? !video.paused : !!lock && !lock.released),
    stop() {
      stopped = true;
      document.removeEventListener('visibilitychange', back);
      video?.remove();
      (lock?.release())?.catch(reportAsyncError);
    },
  };
}

/** The screen's own frame time, ms. */
export async function refreshMs() {
  const times: number[] = [];
  await new Promise<void>((done) => {
    const step = (now: number) => {
      times.push(now);
      if (times.length > 60) done();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const steps = times.slice(1).map((time, i) => time - times[i]).sort((a, b) => a - b);
  return Number(steps[30].toFixed(2));
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = '') {
  const el = document.createElement(tag);
  el.style.cssText = css;
  el.textContent = text;
  return el;
}

/** What the computer calls this device, whatever the browser (e2e/perfStore.ts). */
export async function deviceName() {
  const gl = document.createElement('canvas').getContext('webgl2'), info = gl?.getExtension('WEBGL_debug_renderer_info');
  const gpu = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  const about = { userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, screen: [screen.width, screen.height], pixelRatio: devicePixelRatio, gpu };
  const answer = await fetch('/dev-perf/device', { method: 'POST', body: JSON.stringify(about) });
  return answer.ok ? answer.text() : '';
}

/** Why this map can't be measured: without its scenery, or on the usual map in its place, it is fast, and wrong. */
async function missing(map: string): Promise<string | undefined> {
  if (isSelfContained(map)) return undefined;
  const lists = await Promise.all(['index', 'drafts'].map(async (list) => {
    const res = await fetch(`places-dev/${list}.json`, { cache: 'no-store' });
    return res.ok ? (await res.json() as { places: { slug: string }[] }).places : undefined;
  })).catch(() => []);
  if (!lists[0]) return t.bench.noScenery;
  return lists.flatMap((places) => places ?? []).some((place) => place.slug === map) ? undefined : t.bench.noMap(map);
}

/** Full screen, and a phone turned to landscape: it needs the press that asked for it. */
export async function wholeScreen() {
  await document.documentElement.requestFullscreen();
  const { orientation } = screen as { orientation?: { lock?: (to: string) => Promise<void> } };
  await orientation?.lock?.('landscape').catch(() => { /* a computer or a headset: as it is */ });
}

/** The line at the bottom that says what is measured. */
export function statusLine() {
  const status = element('div', 'position:fixed;inset:auto 0 0 0;z-index:3;padding:6px 10px;background:#000c;font-size:14px;pointer-events:none');
  status.hidden = true;
  return status;
}

type FrameWindow = Window & typeof globalThis & { __bench?: { where?(): Where } };
/** What went wrong in the frame: thrown, and what the game caught and logged (telemetry.ts, reportError). */
function hearErrors(page: FrameWindow, errors: string[]) {
  page.addEventListener('error', (e) => errors.push(e.message));
  page.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  const log = page.console.error.bind(page.console);
  page.console.error = (...said: unknown[]) => {
    errors.push((String(said[0]).startsWith('%c') ? said.slice(2) : said).map((one) => one && typeof one === 'object' && 'message' in one ? String(one.message) : String(one)).join(' '));
    log(...said);
  };
}
/** Asked when it has gone quiet; it must never be what stops the run. */
function whereIn(frame: HTMLIFrameElement) {
  try {
    return (frame.contentWindow as FrameWindow).__bench?.where?.();
  } catch {
    return undefined;
  }
}

/** One preset in a new frame, until it is done, failed or stopped. where: which one it is, for the status line. */
export function runFrame(src: string, where: string, status: HTMLElement, full: boolean, stop?: AbortSignal) {
  const frame = element('iframe', 'position:fixed;inset:0;z-index:1;width:100%;height:100%;border:0');
  // Turned to landscape, a phone's page stayed as tall as it was in portrait: no larger than the screen.
  if (full) {
    frame.style.maxWidth = `${screen.width}px`;
    frame.style.maxHeight = `${screen.height}px`;
  }
  frame.src = src;
  status.textContent = t.bench.loading(where);
  status.hidden = false;
  return new Promise<{ report?: BenchReport; error?: string }>((resolve) => {
    let quiet = 0, last = 'loading';
    const errors: string[] = [];
    frame.addEventListener('load', () => hearErrors(frame.contentWindow as FrameWindow, errors));
    const end = (result: { report?: BenchReport; error?: string }) => {
      removeEventListener('message', hear);
      stop?.removeEventListener('abort', stopped);
      clearInterval(watch);
      frame.remove();
      resolve(result);
    };
    const stopped = () => end({ error: 'stopped' });
    const hear = (event: MessageEvent<BenchMessage>) => {
      if (event.source !== frame.contentWindow || event.origin !== location.origin || !event.data?.bench) return;
      quiet = 0;
      const message = event.data;
      last = message.bench === 'scene' ? `${message.name}, ${message.index + 1} of ${message.of}` : `${last}, ${message.bench}`.replace(/(, measuring)+$/, ', measuring');
      // Nothing is drawn over the game while it is measured.
      if (message.bench === 'measuring') status.hidden = true;
      else if (message.bench === 'scene') {
        status.textContent = t.bench.running(`${where}, ${message.name}`, message.index + 1, message.of);
        status.hidden = false;
      } else if (message.bench === 'done') end({ report: message.report });
      else end({ error: message.error });
    };
    const watch = setInterval(() => { if (!document.hidden && (quiet += 1000) > STUCK_MS) end({ error: stuckError(last, whereIn(frame), errors) }); }, 1000);
    addEventListener('message', hear);
    stop?.addEventListener('abort', stopped);
    document.body.append(frame);
  });
}

export function startRunner() {
  setLanguage(null);
  const params = new URLSearchParams(location.search), last = load();
  const pick = <T extends string>(all: readonly T[], asked: string | null) => asked ? all.filter((one) => asked.split(',').includes(one)) : all;
  const runs: Run[] = pick(RUNS, params.get('runs')).filter((screen) => screen === 'window' || document.fullscreenEnabled)
    .flatMap((screen) => pick(GRAPHICS_PRESETS, params.get('presets')).map((preset) => ({ screen, preset })));
  const unfinished = last && last.version === __APP_VERSION__ && last.done.length > 0 && Date.now() - last.at < RESUME_MS && runs.some((run) => !last.done.includes(idOf(run)));

  document.body.style.cssText = 'margin:0;background:#10161d;color:#fff;font:18px/1.5 sans-serif';
  const card = element('div', 'position:fixed;inset:0;z-index:2;display:flex;flex-direction:column;gap:16px;justify-content:safe center;overflow:auto;max-width:32em;margin:auto;padding:24px');
  const about = element('p', 'margin:0', t.bench.about);
  const names = [...new Set(runs.map((run) => run.preset))].map((preset) => t.graphics.presets[preset as keyof typeof t.graphics.presets]);
  const which = element('p', 'margin:0;font-weight:bold', t.bench.presets(names.join(', ')));
  const label = element('label', 'display:flex;flex-direction:column;gap:4px', t.bench.device);
  const name = element('input', 'font:inherit;padding:12px;border-radius:8px;border:1px solid #888;background:#fff;color:#000');
  name.value = last?.name ?? '';
  name.placeholder = t.bench.deviceExample;
  label.append(name);
  const typed = name.value;
  deviceName().then((known) => { if (known && name.value === typed) name.value = known; }).catch(reportAsyncError);
  const button = (text: string, resume: boolean) => {
    const el = element('button', 'font:inherit;padding:14px;border:0;border-radius:8px;background:#2f7de1;color:#fff', text);
    el.addEventListener('click', () => { go(resume).catch(reportAsyncError); });
    return el;
  };
  // Which code it is: several builds may be served at once.
  const version = element('small', 'opacity:0.7', __APP_VERSION__);
  card.append(about, which, version, label, ...unfinished ? [button(t.bench.resume, true)] : [], button(t.bench.start, false));
  const status = statusLine();
  document.body.append(card, status);
  const map = params.get('map');
  if (map) missing(map).then((why) => {
    if (!why) return;
    for (const el of card.querySelectorAll('button')) el.remove();
    card.append(element('p', 'margin:0;padding:12px;border-radius:8px;background:#7a2620', why));
  }).catch(reportAsyncError);

  function runOne(run: Run, index: number) {
    const query = new URLSearchParams({ bench: 'run', preset: run.preset });
    if (run.screen === 'full') query.set('layers', '1');
    for (const key of ['scenes', 'aircraft', 'season', 'map', 'antialias', 'steady', 'tree_set', 'tree_near', 'tree_dissolve']) if (params.get(key)) query.set(key, params.get(key)!);
    const where = `${index + 1}/${runs.length} ${t.graphics.presets[run.preset as keyof typeof t.graphics.presets]}`;
    return runFrame(`${location.pathname}?${query}`, where, status, run.screen === 'full');
  }

  async function go(resume: boolean) {
    const session: Session = resume && last ? { ...last, name: name.value.trim() }
      : { version: __APP_VERSION__, id: new Date().toISOString().slice(0, 19), name: name.value.trim(), done: [], at: Date.now() };
    save(session);
    const left = runs.filter((run) => !session.done.includes(idOf(run)));
    const awake = keepAwake(); // like the full screen, it needs the tap that brought us here
    if (left[0]?.screen === 'full') {
      await wholeScreen().catch(() => { /* refused: the report says so */ });
    }
    card.hidden = true;
    card.style.display = 'none';
    await sleep(1000); // turned, and the browser's bars gone
    const refresh = await refreshMs();
    const waiting: object[] = [];
    const send = async () => { while (waiting.length && await sendPerf(waiting[0])) waiting.shift(); };
    for (const run of left) {
      if (run.screen === 'window' && document.fullscreenElement) {
        await document.exitFullscreen().catch(() => { /* already out */ });
        await sleep(1500); // the browser's bars come back
      }
      const { report, error } = await runOne(run, runs.indexOf(run));
      waiting.push({
        ...(report ?? { kind: 'bench', version: __APP_VERSION__, preset: run.preset, error, ...(map && { map }) }),
        session: session.id, name: session.name, screen: run.screen, refresh, awake: awake.on(),
      });
      await send();
      session.done.push(idOf(run));
      save(session);
    }
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => { /* already out */ });
    for (let i = 0; waiting.length && i < 20; i++) {
      status.textContent = t.bench.sending;
      status.hidden = false;
      await sleep(3000);
      await send();
    }
    status.hidden = true;
    awake.stop();
    card.replaceChildren(element('p', 'margin:0', `${t.bench.done} ${waiting.length ? t.bench.notSent : t.bench.sent}`));
    card.hidden = false;
    card.style.display = 'flex';
  }
}
