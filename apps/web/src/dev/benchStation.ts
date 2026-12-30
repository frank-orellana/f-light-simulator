// The page a laptop keeps open to be measured (pnpm bench --station; docs/PERFORMANCE.md). One press
// puts it in full screen, where it waits: every few seconds it asks the computer for a job, runs that
// job's build in a frame (benchRunner.ts), sends the results there and waits again. It never loads
// itself again while it waits, as that would end the full screen. Esc stops it.
import { setLanguage, t } from '../i18n';
import { reportAsyncError } from '../platform/errors';
import { browserSummary } from '../platform/telemetry';
import { deviceName, element, keepAwake, refreshMs, runFrame, statusLine, wholeScreen } from './benchRunner';
import { sendPerf } from './sendPerf';
import type { Answer, Beat, StationJob } from './stationMessages';

const EVERY_MS = 4000;
/** After a few crashes of its GPU process Chromium gives no WebGL to any page until it is started again. */
function hasGraphics() {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext(); // given back at once, not when memory is tidied
  return !!gl;
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function startStation() {
  setLanguage(null);
  const page = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; // http: no randomUUID
  let name = '', awake: ReturnType<typeof keepAwake> | undefined, last = '', answers = true, running = false, graphics = hasGraphics();

  document.body.style.cssText = 'margin:0;background:#10161d;color:#fff;font:18px/1.5 sans-serif';
  const card = element('div', 'position:fixed;inset:0;z-index:2;display:flex;flex-direction:column;gap:16px;justify-content:center;max-width:32em;margin:auto;padding:24px');
  const about = element('p', 'margin:0', t.bench.station.about);
  const button = element('button', 'font:inherit;padding:14px;border:0;border-radius:8px;background:#2f7de1;color:#fff', t.bench.station.start);
  const says = element('p', 'margin:0'), which = element('small', 'opacity:0.7');
  card.append(about, button, says, which);
  const status = statusLine();
  document.body.append(card, status);

  const inFull = () => !!document.fullscreenElement;
  /** The browser's and the phone's bars gone too: with them it draws less, and looks faster than it is. */
  const whole = () => inFull() && innerWidth * innerHeight >= 0.9 * screen.width * screen.height;
  function show() {
    const full = inFull();
    card.style.display = running ? 'none' : 'flex';
    about.hidden = button.hidden = full;
    // Dim while it waits, for hours maybe.
    card.style.opacity = full ? '0.5' : '1';
    document.documentElement.style.cursor = full ? 'none' : '';
    says.textContent = [!answers ? t.bench.station.noAnswer : !graphics ? t.bench.station.noGraphics : full ? t.bench.station.waiting : '', last && t.bench.station.last(last)].filter(Boolean).join(' ');
    which.textContent = `${name} ${__APP_VERSION__}`;
  }
  button.addEventListener('click', () => {
    wholeScreen().catch(reportAsyncError);
    awake ??= keepAwake(); // it needs the press too
  });
  document.addEventListener('fullscreenchange', () => {
    if (!inFull()) {
      awake?.stop();
      awake = undefined;
    }
    show();
  });

  async function beat(more: Partial<Beat> = {}): Promise<Answer | undefined> {
    const said: Beat = { page, name, browser: browserSummary(), ready: graphics && whole() && !document.hidden, noGraphics: !graphics || undefined, ...more };
    const answer = await fetch('/station/beat', { method: 'POST', body: JSON.stringify(said) })
      .then((res) => res.ok ? res.json() as Promise<Answer> : undefined, () => undefined);
    answers = !!answer;
    return answer;
  }

  async function run(job: StationJob) {
    const stop = new AbortController(), at = `/job/${job.id}/`, failed: string[] = [], session = `${new Date().toISOString().slice(0, 19)} ${job.id}`;
    const tick = () => {
      beat({ job: job.id, text: status.textContent ?? '' }).then((answer) => { if (answer?.stop) stop.abort(); }).catch(reportAsyncError);
    };
    // A new scene is said at once too: should the browser crash in it, the station knows which one.
    const ticker = setInterval(tick, EVERY_MS), news = new MutationObserver(tick);
    news.observe(status, { childList: true });
    try {
      await sleep(1000);
      const refresh = await refreshMs();
      for (const [i, preset] of job.presets.entries()) {
        const where = `${i + 1}/${job.presets.length} ${t.graphics.presets[preset as keyof typeof t.graphics.presets]}`;
        const { report, error } = await runFrame(`${at}?${new URLSearchParams({ ...job.query, bench: 'run', preset })}`, where, status, true, stop.signal);
        if (stop.signal.aborted) return; // nobody waits for it any more
        const sent = {
          ...(report ?? { kind: 'bench', preset, error }),
          session, name, screen: 'full', refresh, awake: !!awake?.on(), from: job.from,
        };
        let kept = false;
        for (let tries = 0; !kept && tries < 10; tries++) {
          if (tries) await sleep(3000);
          kept = await sendPerf(sent, `${at}dev-perf`);
        }
        if (error || !kept) failed.push(`${preset}: ${error ?? 'not sent'}`);
      }
    } finally {
      clearInterval(ticker);
      news.disconnect();
      status.hidden = true;
    }
    last = new Date().toLocaleTimeString([], { timeStyle: 'short' });
    for (let tries = 0; tries < 10 && !await beat({ job: job.id, done: true, failed }); tries++) await sleep(3000);
  }

  async function wait() {
    for (;; await sleep(EVERY_MS)) {
      if (!graphics) graphics = hasGraphics();
      if (!name) name = await deviceName().catch(() => '');
      const answer = name ? await beat() : undefined;
      if (!name) answers = false;
      // The computer has a newer page: taken while no full screen would be lost.
      if (answer && answer.version !== __APP_VERSION__ && !inFull()) return location.reload();
      if (answer?.job) {
        running = true;
        show();
        await run(answer.job).catch(reportAsyncError);
        running = false;
        graphics = hasGraphics();
      }
      show();
    }
  }
  show();
  wait().catch(reportAsyncError);
}
