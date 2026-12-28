import { inAndroidApp, keystoreTokens } from './androidApp';
import { desktop } from './desktop';
import { sessionFetch } from './sessionFetch';
import { describeError } from './errors';
import { reportError } from './telemetry';

/** `fetch` for the API calls that need the player's session; see sessionFetch.ts. */
export const apiSession = sessionFetch(inAndroidApp ? keystoreTokens : desktop()?.session,
  (err) => reportError({ level: 'warning', code: 'session_store', message: describeError(err) }));
