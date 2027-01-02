// Whether usage reports go by themselves or only once the player says yes (docs/DECISIONS.md, "Usage reports: ask first in
// the EU and the UK"). The server answers from the country, the game from the answer and what the player chose.

/** ISO 3166-1 codes, as Cloudflare's CF-IPCountry has them. */
const ASK_FIRST = new Set([
  // The EU.
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  // Parts of France and Finland with a code of their own, where EU law holds.
  'GF', 'GP', 'MQ', 'RE', 'YT', 'MF', 'AX',
  'IS', 'LI', 'NO', 'SJ',
  'GB',
]);

/** No country: not known (XX), Tor (T1), or only a continent (EU, AP). */
const NO_COUNTRY = new Set(['XX', 'T1', 'EU', 'AP']);

/** Must a player in this country be asked before any usage report? null: the country is not known. */
export function mustAskFirst(country: string | undefined): boolean | null {
  const code = country?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(code) || NO_COUNTRY.has(code)) return null;
  return ASK_FIRST.has(code);
}

export type UsageChoice = 'yes' | 'no';

/**
 * on: reports go. off: the player said no. ask: they must be asked, and nothing goes before. waiting: the server has not
 * answered yet. unknown: it gave no answer, or not one that says, so nothing goes until the next start.
 */
export type UsageState = 'on' | 'off' | 'ask' | 'waiting' | 'unknown';

export interface UsageFacts {
  /** Profile.telemetry. True also for a player who never touched the switch, so true alone is no choice. */
  profile: boolean;
  /** What the player chose on this device: in the strip, or with the switch in Settings. */
  choice: UsageChoice | null;
  under13: boolean;
  /** The server's answer; undefined: none yet. */
  mustAsk: boolean | null | undefined;
}

export function usageState({ profile, choice, under13, mustAsk }: UsageFacts): UsageState {
  if (!profile || choice === 'no') return 'off';
  if (choice === 'yes') return 'on';
  if (under13) return 'off';
  if (mustAsk === undefined) return 'waiting';
  if (mustAsk === null) return 'unknown';
  return mustAsk ? 'ask' : 'on';
}
