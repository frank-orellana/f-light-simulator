// Product policy pending launch-market review. Only the upper band is open-ended.
export const ACCOUNT_AGES = {
  US: 13, BE: 13, EE: 13, FI: 13, LV: 13, MT: 13, PT: 13, SE: 13,
  AT: 14, BG: 14, CY: 14, IT: 14, LT: 14, ES: 14,
  CZ: 15, DK: 15, FR: 15, GR: 15, SI: 15,
  HR: 16, DE: 16, HU: 16, IE: 16, LU: 16, NL: 16, PL: 16, RO: 16, SK: 16,
} as const;

/** How long after the age and country check a new account can be made. */
export const REGISTRATION_SECONDS = 15 * 60;

export function eligibleForAccount(country: unknown, band: unknown): boolean {
  if (typeof country !== 'string' || !Object.hasOwn(ACCOUNT_AGES, country)) return false;
  return typeof band === 'number' && Number.isInteger(band) && band <= 16
    && band >= ACCOUNT_AGES[country as keyof typeof ACCOUNT_AGES];
}
