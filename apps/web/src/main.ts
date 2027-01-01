import './platform/refusedGamepads';
import { keepConsole } from './platform/bugLog';
import { BUG_REPORTS, startBugReports } from './platform/bugReport';
import { reportAsyncError } from './platform/errors';
import { loadCourses } from './platform/courseContent';
import { FRAME_RATE, SHOW_DRAFTS } from './platform/devFeatures';
import { countDownloads } from './platform/downloads';
import { API } from './platform/api';
import { runtime } from './platform/runtime';
import { followWindow } from './platform/desktop';
import { secureAddress } from './platform/secureAddress';
import { PLACES_BASE_URL } from './platform/places';
import { createApp } from 'vue';
import { showUnreleased } from '@f-light/core/release';
import { showFrameRateByDefault } from '@f-light/core/settings';
import App from './App.vue';
import BugReport from './ui/BugReport.vue';
import SavedTrouble from './ui/SavedTrouble.vue';
import { installErrorReporting } from './platform/errors';
import { reportError } from './platform/telemetry';
import { installRenderGuard } from './dev/renderGuard';
import { installLinksOut } from './platform/linksOut';
import { followComputer } from './platform/devServer';

const secure = secureAddress(location.href, API);
if (secure) location.replace(secure);
if (BUG_REPORTS) keepConsole();
followWindow();
countDownloads({ api: API, app: ['electron', 'steam', 'android-app', 'ios-app'].includes(runtime()), places: PLACES_BASE_URL });
if (import.meta.env.APP_ADDRESSES) followComputer({ addresses: import.meta.env.APP_ADDRESSES.split(','), api: import.meta.env.VITE_API_URL!, updates: import.meta.env.APP_UPDATES! });
showUnreleased(SHOW_DRAFTS); // the dev server and a preview built with drafts show unreleased modes, aircraft and maps
showFrameRateByDefault(FRAME_RATE); // on from the start there; it can be turned off
// The benchmark on a device (dev and bench builds only): a page that runs the game in frames.
const bench = (import.meta.env.DEV || import.meta.env.MODE === 'bench') && new URLSearchParams(location.search).get('bench');
if (bench === 'station') {
  import('./dev/benchStation').then(({ startStation }) => startStation()).catch(reportAsyncError);
} else if (bench && bench !== 'run' && bench !== 'manual') {
  import('./dev/benchRunner').then(({ startRunner }) => startRunner()).catch(reportAsyncError);
} else {
  startBugReports();
  if (BUG_REPORTS) createApp(BugReport).mount(document.body.appendChild(document.createElement('div')));
  createApp(SavedTrouble).mount(document.body.appendChild(document.createElement('div')));
  const app = createApp(App);
  // The phone app sends links to other sites to the phone's browser (platform/linksOut.ts).
  if (import.meta.env.MODE === 'android') installLinksOut(reportAsyncError);
  installErrorReporting(app);
  // Preview builds too: they are what phones and headsets try. No console there, so it is reported.
  if (import.meta.env.DEV) installRenderGuard(app);
  else if (import.meta.env.MODE === 'preview') {
    installRenderGuard(app, { report: (r) => reportError({ level: 'warning', code: 'render_guard', message: `${r.component} renders ${r.perSecond} times a second`, source: r.component }) });
  }
  loadCourses(PLACES_BASE_URL).catch(reportAsyncError).finally(() => app.mount('#app')).catch(reportAsyncError);
}
