// The app's half of signing in through the system's browser (docs/ACCOUNTS.md, "Through the system's browser"): what it
// remembers while the player is there, and which answers it takes. appSignIn.ts gives it the app and the server.
import { isSignInToken, readAppReturn, type AppSignInProvider, type AppSignInStart } from '@f-light/core/appSignIn';
import type { AccountUser, ApiResult } from './account';

const KEY = 'f-light.sign-in';
/** As long as the server waits. */
const LASTS = 10 * 60_000;

/** Kept across a restart: Android may close the app behind the browser. Of no use without the server's code. */
interface Pending { provider: AppSignInProvider; state: string; verifier: string; until: number; /** The signed-in player it is linked to. */ link?: string }
export interface AppSignInSwap { code: string; verifier: string; link?: string }
export type Outcome = { provider: AppSignInProvider; link: boolean } & ({ ok: true; user: AccountUser } | { ok: false; code: string });

export interface SignInDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  open(start: AppSignInStart): Promise<void>;
  swap(swap: AppSignInSwap): Promise<ApiResult<AccountUser>>;
  now(): number;
  /** "I'm under 13" stands on this device (under13.ts): no sign-in starts or ends. */
  refused(): boolean;
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async (text: string) => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

export function signInFlow({ storage, open, swap, now, refused }: SignInDeps) {
  /** The last one started, answered or not. */
  function kept(): Pending | null {
    try {
      const it = JSON.parse(storage.getItem(KEY) ?? 'null') as Pending | null;
      return it && isSignInToken(it.state) && isSignInToken(it.verifier) && typeof it.until === 'number' ? it : null;
    } catch { return null; }
  }
  const cancel = () => { storage.removeItem(KEY); };

  return {
    cancel,
    /** What the player is in the browser for. */
    pending: () => { const it = kept(); return it && it.until > now() ? it : null; },

    /** Takes the place of the one before. */
    async start(provider: AppSignInProvider, { link }: Pick<Pending, 'link'> = {}): Promise<void> {
      if (refused()) return;
      const it: Pending = { provider, state: random(), verifier: random(), until: now() + LASTS, link };
      storage.setItem(KEY, JSON.stringify(it));
      try {
        await open({ provider, state: it.state, challenge: await sha256(it.verifier) });
      } catch (err) {
        if (kept()?.state === it.state) cancel();
        throw err;
      }
    },

    /**
     * An address the app was opened with. Null: nobody here asked for it, so it may be anyone's link, and nothing is said.
     * `signedIn`: who is, which may have changed since the press.
     */
    async answer(url: string, signedIn: string | undefined): Promise<Outcome | null> {
      if (refused()) { cancel(); return null; }
      const answer = readAppReturn(url), it = kept();
      if (!answer || !it) return null;
      const said = { provider: it.provider, link: !!it.link }, no = (code: string): Outcome => ({ ...said, ok: false, code });
      // Of a press before the last one, which still waits.
      if (answer.state !== it.state) return it.until > now() ? no('app_sign_in_earlier') : null;
      cancel(); // an answer counts once
      if ('error' in answer) return no(`app_sign_in_${answer.error}`);
      if (it.until <= now()) return no('expired_app_sign_in');
      if (it.link !== signedIn) return no('invalid_app_sign_in');
      const res = await swap({ code: answer.code, verifier: it.verifier, link: it.link });
      return res.ok ? { ...said, ok: true, user: res.data } : no(res.code);
    },
  };
}
