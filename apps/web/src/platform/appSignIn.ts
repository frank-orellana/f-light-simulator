// Google and Steam in the installed apps, through the system's browser: the flow (signInFlow.ts) with this app's way to open
// it and to hear of its return, and what the screens show of it.
import { appSignInUrl, type AppSignInProvider } from '@f-light/core/appSignIn';
import { ref } from 'vue';
import { swapAppSignIn } from './account';
import { inAndroidApp, onSignInReturn, openSignIn } from './androidApp';
import { desktop } from './desktop';
import { atComputer } from './devServer';
import { reportAsyncError } from './errors';
import { signInFlow, type Outcome } from './signInFlow';
import { under13 } from './under13';

export const signsInByBrowser = inAndroidApp || !!desktop();

/** A browser that keeps nothing for this page refuses even to name it (all cookies blocked, in another site's page): nothing is kept then. */
const storage = () => { try { return localStorage; } catch { return undefined; } };
const flow = signInFlow({
  storage: {
    getItem: (key) => storage()?.getItem(key) ?? null,
    setItem: (key, value) => { storage()?.setItem(key, value); },
    removeItem: (key) => { storage()?.removeItem(key); },
  },
  open: async (start) => {
    const app = desktop();
    return app ? app.signIn.open(start) : openSignIn(async (id) => atComputer(appSignInUrl(import.meta.env.VITE_API_URL!, id, start)));
  },
  swap: swapAppSignIn,
  now: Date.now,
  refused: () => under13.value,
});

/** What the player is in the browser for. */
export const signInWaiting = ref<AppSignInProvider | null>(null);
/** How the last one ended, until the account screen has said so. */
export const signInOutcome = ref<Outcome | null>(null);

let timer: ReturnType<typeof setTimeout> | undefined;
function showWaiting() {
  clearTimeout(timer);
  const pending = flow.pending();
  signInWaiting.value = pending?.provider ?? null;
  if (pending) timer = setTimeout(() => {
    flow.cancel();
    signInWaiting.value = null;
    signInOutcome.value = { provider: pending.provider, link: !!pending.link, ok: false, code: 'expired_app_sign_in' };
  }, pending.until - Date.now());
}

/** `link`: the signed-in player's id, to add this way of signing in to that account. Rejects when no browser opens. */
export async function signInByBrowser(provider: AppSignInProvider, link?: string) {
  signInOutcome.value = null;
  try { await flow.start(provider, { link }); } finally { showWaiting(); }
}

export function cancelSignIn() {
  flow.cancel();
  showWaiting();
}

/** From the start of the app. `signedIn` answers once it is known who is; `ended` hears of each answer the player waits for. */
export function hearSignIns(signedIn: () => Promise<string | undefined>, ended: (outcome: Outcome) => void) {
  if (!signsInByBrowser) return;
  showWaiting();
  const heard = (url: string) => {
    signedIn().then((id) => flow.answer(url, id)).then((outcome) => {
      showWaiting();
      if (outcome) ended(signInOutcome.value = outcome);
    }).catch(reportAsyncError);
  };
  const app = desktop();
  if (app) app.signIn.onReturn(heard);
  else onSignInReturn(heard).catch(reportAsyncError);
}
