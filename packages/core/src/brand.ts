// The branding policy (docs/aircraft-references.md): aircraft carry generic names. Real
// manufacturers' and models' names, logos, registrations and liveries are not shipped; their
// specs (weights, sizes, limits) are facts and may be used as physics inputs. A licensed name
// could show only with a licence on file and the flag below on: dormant for now. The list of
// names checked for is in apps/tools/asset-pipeline/brand/terms.ts (not shipped: it names them).

/** Whether licensed brand names may show at all. Off: every aircraft shows its generic name. */
export const ALLOW_LICENSED_BRAND_NAMES = false;

export interface AircraftBrand {
  /** generic: an original name; licensed: a real name used under a licence. */
  status: 'generic' | 'licensed';
  /** The licence: a file name in docs/licenses/ (checked by apps/tools/asset-pipeline/brand/check.ts). */
  licenseRef?: string;
  /** The licensed name's i18n key, shown only when allowed (see showsLicensedName). */
  licensedNameKey?: string;
}

export const GENERIC: AircraftBrand = { status: 'generic' };

/** Whether this aircraft's licensed name may show instead of its generic one. */
export const showsLicensedName = (brand: AircraftBrand | undefined, allowed = ALLOW_LICENSED_BRAND_NAMES) =>
  allowed && brand?.status === 'licensed' && !!brand.licenseRef && !!brand.licensedNameKey;
