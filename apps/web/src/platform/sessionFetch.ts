// How a request to the API carries the player's session. On the website: the browser's HTTP-only cookie, which no
// script can read. In an installed app, whose page is another site than the API: a token, kept by the app's TokenStore.
// Everything that needs the session asks through apiSession.ts, so an app only has to bring a store.

/** Where an installed app keeps its token: encrypted by the system, never localStorage. No answer may say what is in it. */
export interface TokenStore {
  load(): Promise<string | null>;
  save(token: string): Promise<void>;
  clear(): Promise<void>;
}

export type SessionFetch = (url: string, init?: RequestInit) => Promise<Response>;

/** What `failed` hears is safe to report: the store's own error, never the token. */
export function sessionFetch(store?: TokenStore, failed: (err: unknown) => void = () => {}): SessionFetch {
  if (!store) return (url, init) => fetch(url, { credentials: 'include', ...init });

  let token: string | null = null;
  // Asked once: what this page saves or clears later is in `token` already. Unreadable: signed out.
  let loaded: Promise<void> | undefined;
  const load = () => loaded ??= store.load().then((kept) => { token = kept; }, failed);

  /** Kept in memory whatever the store says, so a phone that cannot keep it stays signed in until the app closes. */
  async function keep(next: string | null) {
    token = next;
    await (next ? store!.save(next) : store!.clear()).catch(failed);
  }

  /** Whether the server says that this token is no session, or no longer one. */
  async function ended(path: string, res: Response): Promise<boolean> {
    if (path.endsWith('/v1/auth/sign-out')) return res.ok;
    if (!path.endsWith('/v1/auth/get-session')) return false; // a 401 elsewhere may be a wrong password
    return res.status === 401 || (res.ok && ['', 'null'].includes(await res.clone().text()));
  }

  return async (url, init = {}) => {
    await load();
    const sent = token;
    const headers = new Headers(init.headers);
    if (sent) headers.set('authorization', `Bearer ${sent}`);
    const res = await fetch(url, { ...init, credentials: 'omit', headers });
    const given = res.headers.get('set-auth-token');
    const over = !!sent && await ended(new URL(url).pathname, res);
    // An answer to an older token says nothing of the one that came since.
    if (token === sent && (over || (given && given !== sent))) await keep(over ? null : given);
    return res;
  };
}
